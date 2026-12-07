import Link from "next/link";
import { Layers, ShieldCheck, Users, MessageSquare } from "lucide-react";
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between bg-[#193f33] p-14 text-white lg:flex">
        <Link
          href="/"
          className="flex items-center gap-3 text-2xl font-bold tracking-tight"
        >
          <Layers size={28} />
          relay
        </Link>
        <div className="max-w-md">
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1.5 text-xs text-white/75">
            <MessageSquare size={14} />
            Built for connected teams
          </div>
          <h2 className="text-5xl font-medium leading-tight tracking-tight">
            Good support.
            <br />
            Great people.
            <br />
            <span className="text-[#add4bc]">One place.</span>
          </h2>
          <p className="mt-6 text-base leading-7 text-white/65">
            Bring your team together in a workspace designed around your
            customers.
          </p>
          <div className="mt-10 flex gap-7 text-xs text-white/75">
            <span className="flex items-center gap-2">
              <ShieldCheck size={17} />
              Private by design
            </span>
            <span className="flex items-center gap-2">
              <Users size={17} />
              Made for your team
            </span>
          </div>
        </div>
        <p className="text-xs text-white/45">
          A little intelligence. A lot of human.
        </p>
      </section>
      <section className="flex items-center justify-center bg-card px-6 py-12 sm:px-12">
        <div className="w-full max-w-sm">
          <Link
            href="/"
            className="mb-10 flex items-center gap-2 text-xl font-bold text-primary lg:hidden"
          >
            <Layers size={25} />
            relay
          </Link>
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-primary">
            Your support workspace
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mb-8 mt-3 text-sm leading-6 text-muted-foreground">
            {subtitle}
          </p>
          {children}
          {footer && (
            <div className="mt-7 border-t border-border pt-6 text-center text-sm text-muted-foreground">
              {footer}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
