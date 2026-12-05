"use client";

import { type FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { Button, Input } from "@/components/ui";
import { useLogin } from "@/hooks";
import { TENANT_ID } from "@/lib/api-client";
import { userMessage } from "@/lib/api-error";
import { useAuthStore } from "@/stores/auth-store";

/** Private staff access. Customer-facing pages never link here. */
export default function AdminLoginPage() {
  const router = useRouter();
  const login = useLogin();
  const isAuthed = useAuthStore((state) => state.accessToken !== null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState("/admin");

  useEffect(() => {
    const rawNext = new URLSearchParams(window.location.search).get("next") ?? "/admin";
    setNext(rawNext.startsWith("/admin") ? rawNext : "/admin");
  }, []);
  useEffect(() => { if (isAuthed) router.replace(next); }, [isAuthed, next, router]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await login.mutateAsync({ tenantId: TENANT_ID, identifier: identifier.trim(), password });
      router.replace(next);
    } catch (caught) {
      setError(userMessage(caught));
    }
  }

  return (
    <AuthShell title="Staff access" subtitle="Secure administration for authorised shop staff only." footer={<Link href="/" className="font-medium text-accent hover:underline">Back to storefront</Link>}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Email or phone" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
        <Input label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        {error && <p role="alert" className="text-sm text-[--color-danger]">{error}</p>}
        <Button type="submit" className="w-full" disabled={login.isPending}>{login.isPending ? "Signing in…" : "Sign in to admin"}</Button>
      </form>
    </AuthShell>
  );
}
