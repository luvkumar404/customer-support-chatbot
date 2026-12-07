import { AppError } from "@/lib/errors";
import { getPrisma } from "@/lib/prisma";

export class TenantRepository {
  constructor(readonly organizationId: string) {
    if (!organizationId)
      throw new AppError(401, "Organization context is required.");
  }

  protected get db() {
    return getPrisma();
  }

  // AND prevents user-provided criteria from replacing the mandatory tenant filter.
  protected scope<T extends object>(where: T) {
    return { AND: [{ organizationId: this.organizationId }, where] };
  }
}
