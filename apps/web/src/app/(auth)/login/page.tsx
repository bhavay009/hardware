"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2 } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { AuthShell } from "@/components/auth-shell";
import { TENANT_ID } from "@/lib/api-client";
import { ApiError, userMessage } from "@/lib/api-error";
import { useLogin } from "@/hooks";
import { useAuthStore } from "@/stores/auth-store";

const schema = z.object({
  identifier: z.string().min(3, "Enter your email or phone number"),
  password: z.string().min(1, "Enter your password"),
});

type Form = z.infer<typeof schema>;

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const login = useLogin();
  const isAuthed = useAuthStore((s) => s.accessToken !== null);

  // Where to return after signing in. Only relative paths are honoured —
  // accepting an absolute URL here would be an open-redirect vulnerability.
  const rawNext = params.get("next") ?? "/products";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/products";

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (isAuthed) router.replace(next);
  }, [isAuthed, next, router]);

  async function onSubmit(values: Form) {
    try {
      await login.mutateAsync({ tenantId: TENANT_ID, ...values });
      router.replace(next);
    } catch (err) {
      // Map field-level issues back onto the form; anything else becomes a
      // form-level message.
      if (err instanceof ApiError && err.isValidation) {
        for (const issue of err.issues) {
          setError(issue.field as keyof Form, { message: issue.message });
        }
        return;
      }
      setError("root", { message: userMessage(err) });
    }
  }

  return (
    <AuthShell
      title="Staff sign in"
      subtitle="For shop staff only. Customers do not need an account — browse and send your list on WhatsApp."
      footer={
        <>
          Not staff?{" "}
          <Link href="/" className="font-medium text-accent hover:underline">
            Back to the shop
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <div>
          <Input
            label="Email or phone"
            autoComplete="username"
            placeholder="you@example.com"
            {...register("identifier")}
          />
          {errors.identifier && (
            <p className="mt-1 text-xs text-[--color-danger]">{errors.identifier.message}</p>
          )}
        </div>

        <div>
          <Input
            label="Password"
            type="password"
            autoComplete="current-password"
            {...register("password")}
          />
          {errors.password && (
            <p className="mt-1 text-xs text-[--color-danger]">{errors.password.message}</p>
          )}
        </div>

        {errors.root && (
          <p role="alert" className="rounded-[--radius-sm] bg-[color-mix(in_oklch,var(--color-danger)_12%,transparent)] px-3 py-2 text-xs text-[--color-danger]">
            {errors.root.message}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
          {isSubmitting && <Loader2 className="animate-spin" />}
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}
