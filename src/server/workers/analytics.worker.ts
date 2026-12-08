import {
  AnalyticsRepository,
  analyticsDispatchRepository,
} from "@/server/repositories/analytics.repository";
import { logger } from "@/lib/logger";

export async function dispatchAnalyticsReports() {
  for (const report of await analyticsDispatchRepository.pending()) {
    try {
      await new AnalyticsRepository(report.organizationId).compute(
        report.id,
        report,
      );
    } catch {
      logger.warn(
        { reportId: report.id },
        "Analytics report will retry on the next worker pass",
      );
    }
  }
}
