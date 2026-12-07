import { getPrisma } from "@/lib/prisma";

export async function checkDatabase() {
  const rows = await getPrisma().$queryRaw<Array<{ installed: boolean }>>`
    SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname = 'vector') AS installed
  `;
  if (!rows[0]?.installed) throw new Error("Vector extension is missing");
}
