import { api } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { agentPrincipal, inbox } from "@/server/services/live.service";
export async function GET() {
  return api(async () => inbox(agentPrincipal(await requireActor())));
}
