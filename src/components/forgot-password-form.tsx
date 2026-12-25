"use client";

import { FormEvent, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSent(false);

    try {
      const redirectTo = new URL("/auth/callback", window.location.origin);
      redirectTo.searchParams.set("next", "/reset-password");
      const supabase = createSupabaseBrowserClient();
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: redirectTo.toString(),
      });
      if (recoveryError) {
        setError("We could not send a recovery email. Check the Supabase email and redirect URL settings, then try again.");
        return;
      }
      setSent(true);
    } catch {
      setError("Could not reach the configured Supabase Auth service. Ask an administrator to check the project URL and network connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label>
        Email address
        <input
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {sent && (
        <p className="form-success" role="status">
          If an account exists for this email, a password recovery link will be sent.
        </p>
      )}
      <button className="button button-primary button-wide" disabled={busy}>
        {busy ? "Sending..." : "Send recovery link"}
      </button>
    </form>
  );
}
