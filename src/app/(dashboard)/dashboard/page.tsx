import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  Users,
  ShieldCheck,
  MessageSquare,
} from "lucide-react";
import { requireDashboardSession } from "@/lib/session";
import { getOrganization } from "@/server/services/organization.service";
import { can } from "@/lib/authorization";
import { Button } from "@/components/ui/button";
export default async function DashboardPage() {
  const session = await requireDashboardSession();
  const org = session.organization!;
  const organization = await getOrganization({
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  });
  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium text-muted-foreground">
          Your workspace at a glance
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Welcome, {session.user.name?.split(" ")[0]}.
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Let’s build a better support experience together.
        </p>
      </div>
      <section className="relative overflow-hidden rounded-xl border border-[#d7e4dd] bg-[#edf4ef] p-7 sm:p-9">
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-medium text-primary">
            <ShieldCheck size={14} />
            Your workspace is ready
          </span>
          <h2 className="mt-5 text-2xl font-semibold tracking-tight">
            Start with the people behind your support.
          </h2>
          <p className="mt-3 text-sm leading-7 text-[#566a60]">
            Invite your team, set up your organization, and get ready to put
            your knowledge to work. This is your home for everything that comes
            next.
          </p>
          {can(org.role, "members:read") && (
            <Button asChild className="mt-6">
              <Link href="/dashboard/agents">
                Bring your team together
                <ArrowUpRight size={16} />
              </Link>
            </Button>
          )}
        </div>
      </section>
      <section
        className="grid gap-4 sm:grid-cols-3"
        aria-label="Workspace details"
      >
        {[
          {
            label: "Team members",
            value: organization.memberCount,
            icon: Users,
          },
          {
            label: "Your role",
            value: org.role.charAt(0) + org.role.slice(1).toLowerCase(),
            icon: ShieldCheck,
          },
          {
            label: "Workspace created",
            value: organization.createdAt.toLocaleDateString("en", {
              month: "short",
              day: "numeric",
              year: "numeric",
              timeZone: "UTC",
            }),
            icon: BookOpen,
          },
        ].map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-card p-6"
          >
            <div className="flex items-center justify-between text-muted-foreground">
              <p className="text-xs">{label}</p>
              <Icon size={17} />
            </div>
            <p className="mt-4 text-2xl font-semibold tracking-tight">
              {value}
            </p>
          </div>
        ))}
      </section>
      <section className="rounded-xl border border-border bg-card p-7">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-muted text-muted-foreground">
            <MessageSquare size={20} />
          </span>
          <div>
            <h2 className="font-semibold">
              A little more connected, every step.
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Your support tools are on their way.
            </p>
          </div>
        </div>
        <div className="mt-6 grid gap-6 sm:grid-cols-3">
          {[
            [
              "Knowledge base",
              "Add your documents and help the AI understand your business.",
            ],
            [
              "Customer conversations",
              "Bring AI support and your human team into one inbox.",
            ],
            [
              "Tickets & analytics",
              "Follow every issue and measure how your support improves.",
            ],
          ].map(([title, detail]) => (
            <div key={title}>
              <p className="text-sm font-medium">
                {title}
                <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                  Upcoming
                </span>
              </p>
              <p className="mt-2 text-xs leading-6 text-muted-foreground">
                {detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
