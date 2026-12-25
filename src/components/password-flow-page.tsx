import Link from "next/link";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { AuthShell } from "@/components/brand";
import { PasswordForm } from "@/components/password-form";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type PasswordMode = "set" | "reset";

export async function PasswordFlowPage({
  mode,
  searchParams,
}: {
  mode: PasswordMode;
  searchParams: Promise<{ authError?: string | string[] }>;
}) {
  const params = await searchParams;
  const suppliedError = Array.isArray(params.authError) ? params.authError[0] : params.authError;
  const linkError = suppliedError === "expired" || suppliedError === "invalid" ? suppliedError : null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error && !isAuthSessionMissingError(error)) {
    console.error("Could not verify the password flow session:", error.message);
  }

  return (
    <AuthShell>
      <Link className="back-link" href="/">← Back to sign in</Link>
      <p className="eyebrow">{mode === "set" ? "ACCOUNT SETUP" : "ACCOUNT RECOVERY"}</p>
      <h1>{mode === "set" ? "Set your password" : "Reset your password"}</h1>
      <p className="muted">
        {mode === "set"
          ? "Choose a password for your Solver Academy account."
          : "Choose a new password for your Solver Academy account."}
      </p>
      <PasswordForm
        mode={mode}
        canSetPassword={Boolean(data.user && !error && !linkError)}
        linkError={linkError}
      />
    </AuthShell>
  );
}
