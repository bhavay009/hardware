import Link from "next/link";
import { Wordmark } from "@/components/landing/wordmark";

/** Shared chrome for the sign-in and registration pages. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <div className="relative grid min-h-dvh place-items-center px-5 py-16">
      <div aria-hidden className="pointer-events-none absolute inset-0 grid-blueprint opacity-50" />

      <div className="relative w-full max-w-sm">
        <Link href="/" className="mb-8 flex items-center justify-center">
          <Wordmark />
        </Link>

        <div className="rounded-[--radius-lg] border border-border bg-surface p-7 shadow-[var(--shadow-soft)]">
          <h1 className="font-display text-xl font-semibold">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>

        <p className="mt-5 text-center text-sm text-muted-foreground">{footer}</p>
      </div>
    </div>
  );
}
