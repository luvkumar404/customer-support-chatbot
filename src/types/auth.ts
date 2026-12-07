export type Role = "OWNER" | "ADMIN" | "AGENT";

export type Actor = {
  userId: string;
  membershipId: string;
  organizationId: string;
  role: Role;
};

export type OrganizationSession = {
  id: string;
  name: string;
  slug: string;
  membershipId: string;
  role: Role;
};
