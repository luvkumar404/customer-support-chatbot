export type EligibleAgent = {
  membershipId: string;
  maxConcurrent: number;
  load: number;
  lastAssignedAt: Date | null;
};
export function chooseAgent(agents: EligibleAgent[]) {
  return agents
    .filter((a) => a.load < a.maxConcurrent)
    .sort(
      (a, b) =>
        a.load - b.load ||
        (a.lastAssignedAt?.getTime() ?? 0) -
          (b.lastAssignedAt?.getTime() ?? 0) ||
        a.membershipId.localeCompare(b.membershipId),
    )[0];
}
export function canTransition(
  from: string,
  action: "handoff" | "return_ai" | "close",
) {
  return action === "handoff"
    ? from === "AI"
    : action === "return_ai"
      ? from === "HUMAN"
      : ["AI", "WAITING_HUMAN", "HUMAN"].includes(from);
}
