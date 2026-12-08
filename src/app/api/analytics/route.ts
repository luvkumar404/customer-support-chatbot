import { api } from "@/lib/api";
import { requireActor } from "@/lib/session";
import {
  defaultAnalyticsRange,
  analyticsRangeSchema,
} from "@/schemas/analytics";
import { analyticsReport } from "@/server/services/analytics.service";
export async function GET(request: Request) {
  return api(async () =>
    analyticsReport(
      await requireActor(),
      analyticsRangeSchema.parse({
        ...defaultAnalyticsRange(),
        ...Object.fromEntries(new URL(request.url).searchParams),
      }),
    ),
  );
}
