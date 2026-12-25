"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type PasswordMode = "set" | "reset";
type LinkError = "expired" | "invalid" | null;

export function PasswordForm({
  mode,
  canSetPassword,
  linkError,
}: {
  mode: PasswordMode;
  canSetPassword: boolean;
  linkError: LinkError;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (password.length < 12 || password.length > 128) {
      setError("Use a password between 12 and 128 characters.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError("We could not update your password. Please try again or request a new link.");
        return;
      }
      setSaved(true);
      router.replace("/");
      router.refresh();
    } catch {
      setError("We could not update your password right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const unavailableMessage = linkError === "expired"
    ? "This link has expired or was already used. Request a new recovery link to continue."
    : linkError === "invalid"
      ? "This link is invalid or could not be verified. Request a new recovery link to continue."
      : "A valid invitation or recovery link is required to set a password. Request a new recovery link to continue.";

  return (
    <>
      {canSetPassword ? (
        <form className="form-stack" onSubmit={submit}>
          <label>
            New password
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <label>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={128}
              required
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </label>
          <p className="muted">Use 12 to 128 characters. A unique passphrase is recommended.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          {saved && <p className="form-success" role="status">Password updated. Opening your dashboard...</p>}
          <button className="button button-primary button-wide" disabled={busy}>
            {busy ? "Saving..." : mode === "set" ? "Set password" : "Reset password"}
          </button>
        </form>
      ) : (
        <>
          <p className="form-error" role="alert">{unavailableMessage}</p>
          <p className="auth-footer">
            <Link href="/forgot-password">Request a new recovery link</Link>
          </p>
        </>
      )}
    </>
  );
}
