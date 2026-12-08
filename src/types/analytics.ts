export type AnalyticsPayload = {
  conversations: number;
  closed: number;
  aiResolutionRate: number | null;
  handoffRate: number | null;
  averageFirstResponseSeconds: number | null;
  averageResolutionSeconds: number | null;
  ticketVolume: number;
  currentBacklog: number;
  csat: {
    responses: number;
    average: number | null;
    positiveRate: number | null;
  };
  daily: { date: string; conversations: number }[];
  usage: {
    provider: string;
    model: string;
    calls: number;
    tokensIn: number;
    tokensOut: number;
    unknownTokens: number;
    knownCostUsd: number;
    unpricedCalls: number;
  }[];
};
export type AnalyticsResult = {
  status: "pending" | "ready";
  generatedAt: string | null;
  payload: AnalyticsPayload | null;
};
