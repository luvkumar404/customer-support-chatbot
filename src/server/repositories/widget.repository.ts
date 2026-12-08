import { getPrisma } from "@/lib/prisma";
import { TenantRepository } from "@/server/repositories/tenant.repository";
import type { WidgetSettings } from "@/schemas/widget";
export const widgetDirectory = {
  byKey(key: string) {
    return getPrisma().organization.findUnique({
      where: { widgetKey: key },
      select: { id: true, widgetKey: true, settings: true },
    });
  },
};
export class WidgetRepository extends TenantRepository {
  organization() {
    return this.db.organization.findUnique({
      where: { id: this.organizationId },
      select: { widgetKey: true, settings: true },
    });
  }
  async save(settings: WidgetSettings) {
    await this.db
      .$executeRaw`UPDATE "Organization" SET "settings" = jsonb_set("settings", '{widget}', ${JSON.stringify(settings)}::jsonb, true), "updatedAt" = NOW() WHERE "id" = ${this.organizationId}`;
  }
  customer(id: string, origin: string) {
    return this.db.customer.findFirst({ where: this.scope({ id, origin }) });
  }
  createCustomer(origin: string) {
    return this.db.customer.create({
      data: { organizationId: this.organizationId, origin },
    });
  }
}
