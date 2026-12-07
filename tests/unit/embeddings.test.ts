import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OpenAIEmbeddings,
  validEmbedding,
} from "@/server/providers/embeddings/openai";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
function configure() {
  vi.stubEnv("S3_BUCKET", "knowledge");
  vi.stubEnv("OPENAI_API_KEY", "test-key-not-a-real-secret");
}
describe("embedding provider", () => {
  it("requires live credentials without a production fake fallback", async () => {
    configure();
    vi.stubEnv("OPENAI_API_KEY", "");
    await expect(
      new OpenAIEmbeddings().embed(["policy"]),
    ).rejects.toMatchObject({
      code: "EMBEDDINGS_NOT_CONFIGURED",
      retryable: false,
    });
  });
  it("batches requests and restores provider index order", async () => {
    configure();
    const fetcher = vi.fn(async (_url: string, options: { body: string }) => {
      const body = JSON.parse(options.body);
      return Response.json({
        data: body.input
          .map((_: string, index: number) => ({
            index,
            embedding: [index + 1, ...Array(1535).fill(0)],
          }))
          .reverse(),
      });
    });
    vi.stubGlobal("fetch", fetcher);
    const result = await new OpenAIEmbeddings().embed(Array(35).fill("policy"));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result).toHaveLength(35);
    expect(result[0][0]).toBe(1);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).dimensions).toBe(1536);
  });
  it.each([429, 500, 408])(
    "retries temporary provider response %s without leaking its body",
    async (status) => {
      configure();
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response("secret document content", { status })),
      );
      await expect(
        new OpenAIEmbeddings().embed(["policy"]),
      ).rejects.toMatchObject({ retryable: true });
      await expect(
        new OpenAIEmbeddings().embed(["policy"]),
      ).rejects.not.toThrow("secret document content");
    },
  );
  it("does not retry invalid credentials and rejects malformed vectors", async () => {
    configure();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("secret", { status: 401 })),
    );
    await expect(
      new OpenAIEmbeddings().embed(["policy"]),
    ).rejects.toMatchObject({ retryable: false });
    expect(validEmbedding(Array(1536).fill(0))).toBe(false);
    expect(validEmbedding([1, 2])).toBe(false);
    expect(validEmbedding([NaN, ...Array(1535).fill(1)])).toBe(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ data: [{ index: 0, embedding: [1, 2] }] }),
      ),
    );
    await expect(
      new OpenAIEmbeddings().embed(["policy"]),
    ).rejects.toMatchObject({ code: "EMBEDDINGS_INVALID" });
  });
});
