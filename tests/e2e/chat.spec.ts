import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
import { getStorage } from "../../src/server/providers/storage/s3";

import { appOrigin as origin } from "../helpers/browser-origins";
const email = `chat-${randomUUID()}@example.test`;
const password = "chat browser test passphrase 2026";
test.afterAll(async () => {
  const db = getPrisma();
  const user = await db.user.findUnique({
    where: { email },
    include: { memberships: true },
  });
  if (user) {
    const orgs = user.memberships.map((m) => m.organizationId);
    const sources = await db.knowledgeSource.findMany({
      where: { organizationId: { in: orgs } },
    });
    for (const source of sources) await getStorage().delete(source.s3Key);
    await db.organization.deleteMany({ where: { id: { in: orgs } } });
    await db.user.delete({ where: { id: user.id } });
  }
  getStorage().close();
  await db.$disconnect();
});
test("admin test chat streams cited fallback answers and reloads persisted history", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
  expect(
    (
      await request.post("/api/chat", {
        headers: { origin },
        data: { question: "refund" },
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { origin },
        data: {
          name: "Chat Owner",
          email,
          password,
          organizationName: "Chat Browser Workspace",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const question = "Refunds are available within 30 days.";
  const response = await page.request.post("/api/knowledge-base", {
    headers: { origin },
    data: { title: "Refund policy", text: question },
  });
  expect(response.status()).toBe(201);
  const source = await response.json();
  await expect
    .poll(
      async () =>
        (
          await getPrisma().knowledgeSource.findUnique({
            where: { id: source.id },
          })
        )?.status,
      { timeout: 45000 },
    )
    .toBe("READY");
  await page.getByRole("link", { name: "Test chat", exact: true }).click();
  await page.getByLabel("Your question").fill(question);
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(page.getByRole("status")).toHaveText("Answered by gemini.");
  await expect(page.getByRole("log")).toContainText(
    "Refunds are available within 30 days. [1]",
  );
  await page.getByText("[1] Refund policy", { exact: true }).click();
  await expect(page.getByRole("log")).toContainText(question);
  const chats = await (await page.request.get("/api/chat")).json();
  const id = chats.conversations[0].id;
  await page.reload();
  await page.getByLabel("Recent chats").selectOption(id);
  await expect(page.getByRole("log")).toContainText("30 days. [1]");
  const history = await (
    await page.request.get(`/api/chat?conversationId=${id}`)
  ).json();
  expect(history.messages).toHaveLength(2);
  expect(
    (
      await page.request.post("/api/chat", {
        headers: { origin: "https://foreign.example" },
        data: { question },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post("/api/chat", {
        headers: { origin },
        data: { question, organizationId: "forged" },
      })
    ).status(),
  ).toBe(400);
  const session = await (await page.request.get("/api/auth/session")).json();
  await getPrisma().membership.update({
    where: { id: session.organization.membershipId },
    data: { role: "AGENT" },
  });
  expect(
    (
      await page.request.post("/api/chat", {
        headers: { origin },
        data: { question },
      })
    ).status(),
  ).toBe(403);
  expect(
    (await page.request.get(`/api/chat?conversationId=${id}`)).status(),
  ).toBe(403);
  expect(
    (
      await page.request.patch("/api/chat/settings", {
        headers: { origin },
        data: { providerOrder: ["gemini"] },
      })
    ).status(),
  ).toBe(403);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
});
