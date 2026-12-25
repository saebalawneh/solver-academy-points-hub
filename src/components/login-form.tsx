"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { AuthShell } from "@/components/brand";

export function LoginForm({ message }: { message?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(message ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError("Could not sign in with those credentials. Check your email and password, then try again.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Could not sign in right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <p className="eyebrow">SIGN IN</p>
      <h1>Welcome back</h1>
      <p className="muted">One clear view of the work, progress, and people moving us forward.</p>
      <form className="form-stack" onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary button-wide" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
      </form>
      <p className="auth-footer"><Link href="/forgot-password">Forgot your password?</Link></p>
      <p className="auth-footer">New to the hub? <Link href="/request-access">Request access</Link></p>
    </AuthShell>
  );
}
