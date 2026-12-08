import { z } from "zod";
const prices = z.record(
  z.string(),
  z
    .object({
      inputPerMillion: z.number().nonnegative().finite(),
      outputPerMillion: z.number().nonnegative().finite(),
    })
    .strict(),
);
export function estimateUsageCost(
  provider: string,
  model: string,
  tokensIn?: number,
  tokensOut?: number,
): string | null {
  if (provider === "none") return "0";
  if (tokensIn == null || tokensOut == null) return null;
  try {
    const parsed = prices.parse(
      JSON.parse(process.env.LLM_PRICING_JSON || "{}"),
    );
    const price = parsed[`${provider}:${model}`];
    if (!price) return null;
    const cost =
      (tokensIn * price.inputPerMillion + tokensOut * price.outputPerMillion) /
      1000000;
    return Number.isFinite(cost) && cost < 100000000 ? cost.toFixed(10) : null;
  } catch {
    return null;
  }
}
