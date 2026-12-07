import { api, assertSameOrigin, readJson } from "@/lib/api";
import { registerSchema } from "@/schemas/auth";
import { registerAccount } from "@/server/services/auth.service";

export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    await registerAccount(await readJson(request, registerSchema));
    return { created: true };
  }, 201);
}
