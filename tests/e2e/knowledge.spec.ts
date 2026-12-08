import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
import { getStorage } from "../../src/server/providers/storage/s3";
import { samplePdf } from "../helpers/documents";

import { appOrigin as origin } from "../helpers/browser-origins";
const emails: string[] = [];
const password = "knowledge browser test password 2026";
async function account(page: Page, organizationName: string) {
  const email = `knowledge-${randomUUID()}@example.test`;
  emails.push(email);
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { origin },
        data: { email, name: "Knowledge Owner", password, organizationName },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return (await page.request.get("/api/auth/session")).json();
}
test.afterAll(async () => {
  const db = getPrisma();
  const users = await db.user.findMany({
    where: { email: { in: emails } },
    select: {
      id: true,
      memberships: {
        where: { role: "OWNER" },
        select: { organizationId: true },
      },
    },
  });
  const orgIds = users.flatMap((user) =>
    user.memberships.map((member) => member.organizationId),
  );
  const sources = await db.knowledgeSource.findMany({
    where: { organizationId: { in: orgIds } },
  });
  for (const source of sources) {
    await getStorage().delete(source.s3Key);
    if (source.uploadKey) await getStorage().delete(source.uploadKey);
  }
  await db.organization.deleteMany({ where: { id: { in: orgIds } } });
  await db.user.deleteMany({
    where: { id: { in: users.map((user) => user.id) } },
  });
  getStorage().close();
  await db.$disconnect();
});

test("PDF upload becomes ready with vectors; reprocess, pasted text, failure, and deletion work", async ({
  page,
}) => {
  test.setTimeout(150000);
  const session = await account(page, "Knowledge Browser Workspace");
  await page.getByRole("link", { name: "Knowledge base", exact: true }).click();
  await page.getByLabel("Document title").fill("Returns guide");
  await page.getByLabel("Document file").setInputFiles({
    name: "returns.pdf",
    mimeType: "application/pdf",
    buffer: samplePdf(),
  });
  await page.getByRole("button", { name: "Add document", exact: true }).click();
  const pdf = page.getByRole("article", { name: "Returns guide", exact: true });
  await expect(pdf.getByText("Ready", { exact: true })).toBeVisible({
    timeout: 60000,
  });
  const source = await getPrisma().knowledgeSource.findFirstOrThrow({
    where: { organizationId: session.organization.id, title: "Returns guide" },
  });
  expect(source.chunkCount).toBeGreaterThan(0);
  const vectors = await getPrisma().$queryRaw<
    { dimension: number }[]
  >`SELECT vector_dims("embedding") AS dimension FROM "Chunk" WHERE "organizationId" = ${session.organization.id} AND "sourceId" = ${source.id}`;
  expect(vectors.every((vector) => vector.dimension === 1536)).toBe(true);
  await pdf.getByRole("button", { name: "Re-process", exact: true }).click();
  await expect
    .poll(
      async () =>
        (
          await getPrisma().knowledgeSource.findFirst({
            where: { organizationId: session.organization.id, id: source.id },
          })
        )?.generation,
    )
    .toBe(2);
  await expect(pdf.getByText("Ready", { exact: true })).toBeVisible({
    timeout: 60000,
  });
  await expect
    .poll(
      async () => {
        const current = await getPrisma().knowledgeSource.findFirst({
          where: { organizationId: session.organization.id, id: source.id },
        });
        return {
          generation: current?.generation,
          status: current?.status,
          chunks: await getPrisma().chunk.count({
            where: {
              organizationId: session.organization.id,
              sourceId: source.id,
            },
          }),
        };
      },
      { timeout: 45000 },
    )
    .toEqual({ generation: 2, status: "READY", chunks: source.chunkCount });
  await page.getByRole("button", { name: "Paste text", exact: true }).click();
  await page.getByLabel("Document title").fill("Shipping policy");
  await page
    .getByLabel("Document text")
    .fill("# Shipping\n\nOrders arrive within three working days.");
  await page.getByRole("button", { name: "Add document", exact: true }).click();
  await expect(
    page
      .getByRole("article", { name: "Shipping policy", exact: true })
      .getByText("Ready", { exact: true }),
  ).toBeVisible({ timeout: 45000 });
  await page
    .getByRole("button", { name: "Upload a file", exact: true })
    .click();
  await page.getByLabel("Document title").fill("Broken PDF");
  await page.getByLabel("Document file").setInputFiles({
    name: "broken.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("invalid PDF contents"),
  });
  await page.getByRole("button", { name: "Add document", exact: true }).click();
  const broken = page.getByRole("article", { name: "Broken PDF", exact: true });
  await expect(broken.getByText("Failed", { exact: true })).toBeVisible({
    timeout: 45000,
  });
  await expect(broken).toContainText("not a valid PDF");
  await expect(
    broken.getByRole("button", { name: "Retry processing" }),
  ).toBeVisible();
  await pdf.getByRole("button", { name: "Delete", exact: true }).click();
  await pdf
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(pdf).toHaveCount(0, { timeout: 30000 });
  expect(
    await getPrisma().chunk.count({
      where: { organizationId: session.organization.id, sourceId: source.id },
    }),
  ).toBe(0);
  await expect(getStorage().read(source.s3Key, 10000)).rejects.toMatchObject({
    code: "MISSING_DOCUMENT",
  });
});

test("knowledge APIs do not cross organizations", async ({ browser }) => {
  const a = await browser.newContext({ baseURL: origin });
  const b = await browser.newContext({ baseURL: origin });
  try {
    const pageA = await a.newPage();
    const pageB = await b.newPage();
    const first = await account(pageA, "Knowledge Alpha");
    const second = await account(pageB, "Knowledge Beta");
    const response = await a.request.post("/api/knowledge-base", {
      headers: { origin },
      data: {
        title: "Alpha private",
        text: "Only Alpha may access this policy.",
      },
    });
    expect(response.status()).toBe(201);
    const source = await response.json();
    const otherList = await (await b.request.get("/api/knowledge-base")).json();
    expect(otherList.sources).toEqual([]);
    for (const action of ["complete", "reprocess"])
      expect(
        (
          await b.request.post(`/api/knowledge-base/${source.id}/${action}`, {
            headers: { origin },
          })
        ).status(),
      ).toBe(404);
    expect(
      (
        await b.request.delete(`/api/knowledge-base/${source.id}`, {
          headers: { origin },
        })
      ).status(),
    ).toBe(404);
    expect(
      (
        await a.request.post("/api/knowledge-base", {
          headers: { origin },
          data: {
            title: "Forged tenant",
            text: "Denied",
            organizationId: second.organization.id,
          },
        })
      ).status(),
    ).toBe(400);
    await expect
      .poll(
        async () =>
          (
            await getPrisma().knowledgeSource.findFirst({
              where: { organizationId: first.organization.id, id: source.id },
            })
          )?.status,
        { timeout: 45000 },
      )
      .toBe("READY");
  } finally {
    await a.close();
    await b.close();
  }
});
