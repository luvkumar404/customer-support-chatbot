"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Settings,
  MessageSquare,
  BookOpen,
  Ticket,
  BarChart3,
} from "lucide-react";
import { can } from "@/lib/authorization";
import type { Role } from "@/types/auth";
import { cn } from "@/lib/utils";
export function DashboardNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const links = [
    { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
    {
      href: "/dashboard/conversations",
      label: "Conversations",
      icon: MessageSquare,
    },
    { href: "/dashboard/tickets", label: "Tickets", icon: Ticket },
    ...(can(role, "organization:update")
      ? [
          {
            href: "/dashboard/widget",
            label: "Website widget",
            icon: MessageSquare,
          },
        ]
      : []),
    ...(can(role, "chat:test")
      ? [
          {
            href: "/dashboard/test-chat",
            label: "Test chat",
            icon: MessageSquare,
          },
        ]
      : []),
    ...(can(role, "knowledge:manage")
      ? [
          {
            href: "/dashboard/knowledge-base",
            label: "Knowledge base",
            icon: BookOpen,
          },
        ]
      : []),
    ...(can(role, "members:read")
      ? [{ href: "/dashboard/agents", label: "Team", icon: Users }]
      : []),
    ...(can(role, "organization:update")
      ? [{ href: "/dashboard/settings", label: "Settings", icon: Settings }]
      : []),
  ];
  return (
    <nav aria-label="Main navigation" className="space-y-1">
      <div className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-widest text-white/40">
        Workspace
      </div>
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={pathname === href ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-white/65 transition-colors hover:bg-white/5 hover:text-white",
            pathname === href && "bg-white/10 text-white",
          )}
        >
          <Icon size={17} />
          {label}
        </Link>
      ))}
      <div className="mb-3 mt-8 px-3 text-[10px] font-semibold uppercase tracking-widest text-white/40">
        Coming next
      </div>
      {[{ label: "Analytics", icon: BarChart3 }].map(
        ({ label, icon: Icon }) => (
          <span
            key={label}
            aria-disabled="true"
            className="flex items-center gap-3 px-3 py-2.5 text-sm text-white/30"
          >
            <Icon size={17} />
            {label}
          </span>
        ),
      )}
    </nav>
  );
}
