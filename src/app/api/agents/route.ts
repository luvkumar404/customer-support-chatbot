import { api } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { listAgents } from "@/server/services/organization.service";
export async function GET() {
  return api(async () => listAgents(await requireActor()));
}
