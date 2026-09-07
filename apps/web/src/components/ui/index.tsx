"use client";

/**
 * Core UI primitives — the Shadcn approach: we own the source, so variants are
 * expressed with CVA against the *semantic* token layer (bg-accent,
 * text-muted-foreground) and never against raw palette steps. That is what
 * makes per-tenant theming in Phase 5 a variable override rather than a rewrite.
 */

import { cva, type VariantProps } from "class-variance-authority";
import { ChevronDown, Moon, Sun } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import Link from "next/link";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

/* ── Button ─────────────────────────────────────────────────────────────── */

// Exported so a link can wear button styling without an <a> nested in a
// <button> — which is what an "open WhatsApp" action actually needs.
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        // The main CTA: solid ink. Editorial sites lead with black, not brand
        // colour — the accent is reserved for small, sparing details.
        primary: "bg-foreground text-background hover:opacity-90",
        secondary:
          "bg-foreground text-background hover:opacity-90",
        outline:
          "border border-border-strong bg-transparent hover:bg-muted hover:border-foreground/40",
        ghost: "bg-transparent hover:bg-muted",
        // Accent variant — used sparingly (a handful of moments per page, never
        // the default CTA colour).
        accent:
          "bg-accent text-accent-foreground hover:bg-accent-hover",
        gold: "bg-foreground text-background hover:opacity-90",
        glass: "glass text-foreground hover:bg-[var(--surface)]",
      },
      size: {
        sm: "h-9 rounded-[--radius-sm] px-3.5 text-sm [&_svg]:size-4",
        md: "h-11 rounded-[--radius-md] px-5 text-sm [&_svg]:size-4",
        lg: "h-13 rounded-[--radius-md] px-7 text-base [&_svg]:size-5",
        icon: "size-10 rounded-[--radius-sm] [&_svg]:size-4",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

/**
 * Button-styled `<Link>`.
 *
 * Needed because a Server Component cannot call `buttonVariants()` directly —
 * it is a plain function exported from a "use client" module, and only JSX
 * (rendering a client *component*) can cross that boundary, not invoking one
 * of its functions. Server pages that want a button-styled link render this
 * component instead of composing `buttonVariants()` themselves.
 */
export interface LinkButtonProps
  extends ComponentProps<typeof Link>,
    VariantProps<typeof buttonVariants> {}

export function LinkButton({ className, variant, size, ...props }: LinkButtonProps) {
  return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

/* ── Card ───────────────────────────────────────────────────────────────── */

export function Card({
  className,
  interactive = false,
  ...props
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-[--radius-lg] border border-border bg-surface",
        interactive &&
          "transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-1 hover:border-border-strong hover:shadow-[var(--shadow-lifted)]",
        className,
      )}
      {...props}
    />
  );
}

/* ── Badge ──────────────────────────────────────────────────────────────── */

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border font-medium",
  {
    variants: {
      variant: {
        default: "border-border bg-muted text-muted-foreground",
        accent: "border-transparent bg-accent-subtle text-accent",
        outline: "border-border-strong bg-transparent text-foreground",
        success: "border-transparent bg-[color-mix(in_oklch,var(--color-success)_16%,transparent)] text-[--color-success]",
      },
      size: {
        sm: "px-2 py-0.5 text-2xs",
        md: "px-3 py-1 text-xs",
      },
    },
    defaultVariants: { variant: "default", size: "md" },
  },
);

export function Badge({
  className,
  variant,
  size,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant, size }), className)} {...props} />;
}

/* ── Eyebrow: the small labelled rule above every section heading ────────── */

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span className="h-px w-8 bg-accent" aria-hidden />
      <span className="font-mono text-2xs uppercase tracking-[0.2em] text-accent">{children}</span>
    </div>
  );
}

/* ── Input ──────────────────────────────────────────────────────────────── */

export function Input({
  className,
  label,
  id: idProp,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const generated = useId();
  const id = idProp ?? generated;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="mb-2 block text-sm font-medium text-foreground">
          {label}
        </label>
      )}
      <input
        id={id}
        className={cn(
          "h-11 w-full rounded-[--radius-sm] border border-border bg-surface px-4 text-sm",
          "placeholder:text-muted-foreground transition-colors duration-200",
          "hover:border-border-strong focus:border-accent focus:outline-none focus-visible:outline-none",
          "focus:ring-2 focus:ring-[color-mix(in_oklch,var(--accent)_30%,transparent)]",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function Textarea({
  className,
  label,
  id: idProp,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  const generated = useId();
  const id = idProp ?? generated;

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="mb-2 block text-sm font-medium text-foreground">
          {label}
        </label>
      )}
      <textarea
        id={id}
        className={cn(
          "w-full rounded-[--radius-sm] border border-border bg-surface px-4 py-3 text-sm",
          "placeholder:text-muted-foreground transition-colors duration-200 resize-y",
          "hover:border-border-strong focus:border-accent focus:outline-none focus-visible:outline-none",
          "focus:ring-2 focus:ring-[color-mix(in_oklch,var(--accent)_30%,transparent)]",
          className,
        )}
        {...props}
      />
    </div>
  );
}

/* ── Accordion ──────────────────────────────────────────────────────────────
   Built on native <button> + aria-expanded rather than a div with a click
   handler, so keyboard and screen-reader behaviour is correct by construction. */

const AccordionCtx = createContext<{
  open: string | null;
  setOpen: (v: string | null) => void;
}>({ open: null, setOpen: () => {} });

export function Accordion({ children, className }: { children: ReactNode; className?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <AccordionCtx.Provider value={{ open, setOpen }}>
      <div className={className}>{children}</div>
    </AccordionCtx.Provider>
  );
}

export function AccordionItem({
  value,
  question,
  children,
}: {
  value: string;
  question: string;
  children: ReactNode;
}) {
  const { open, setOpen } = useContext(AccordionCtx);
  const isOpen = open === value;
  const panelId = `faq-panel-${value}`;
  const buttonId = `faq-button-${value}`;

  return (
    <div className="border-b border-border">
      <h3>
        <button
          id={buttonId}
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setOpen(isOpen ? null : value)}
          className="flex w-full items-center justify-between gap-6 py-6 text-left transition-colors hover:text-accent"
        >
          <span className="font-display text-base font-medium sm:text-lg">{question}</span>
          <ChevronDown
            aria-hidden
            className={cn(
              "size-5 shrink-0 text-muted-foreground transition-transform duration-400 ease-[cubic-bezier(0.16,1,0.3,1)]",
              isOpen && "rotate-180 text-accent",
            )}
          />
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={panelId}
            role="region"
            aria-labelledby={buttonId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="pb-6 pr-12 text-sm leading-relaxed text-muted-foreground sm:text-base">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ── Theme toggle ───────────────────────────────────────────────────────────
   Renders a stable placeholder until mounted. Reading `theme` during SSR
   produces a hydration mismatch, and the usual "fix" of suppressing the
   warning just hides a flash of the wrong icon. */

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={mounted ? `Switch to ${isDark ? "light" : "dark"} theme` : "Toggle theme"}
      className="relative grid size-10 place-items-center rounded-[--radius-sm] border border-border bg-surface transition-colors hover:bg-muted"
    >
      {mounted ? (
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={isDark ? "moon" : "sun"}
            initial={{ opacity: 0, rotate: -90, scale: 0.6 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={{ opacity: 0, rotate: 90, scale: 0.6 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="grid place-items-center"
          >
            {isDark ? <Moon className="size-4" /> : <Sun className="size-4" />}
          </motion.span>
        </AnimatePresence>
      ) : (
        <Sun className="size-4 opacity-0" />
      )}
    </button>
  );
}
