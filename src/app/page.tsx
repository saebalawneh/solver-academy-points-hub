import { isAuthSessionMissingError } from "@supabase/supabase-js";
import { AuthShell } from "@/components/brand";
import { LoginForm } from "@/components/login-form";
import { DashboardShell } from "@/components/dashboard-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isInvalidRefreshTokenError } from "@/lib/supabase/session";

const sessionExpiredMessage = "Your session has expired or is no longer valid. Please sign in again.";

function SetupNotice() {
  return (
    <AuthShell wide>
      <p className="eyebrow">SOLVER ACADEMY</p>
      <h1>Points &amp; Performance Hub</h1>
      <p className="muted">Connect this workspace to your Supabase project to finish setup.</p>
      <ol className="setup-list">
        <li>Copy <code>.env.example</code> to <code>.env.local</code> and enter your Supabase URL and anon key.</li>
        <li>Apply both SQL migrations in <code>supabase/migrations</code> to your Supabase database.</li>
        <li>Invite your first user, then promote that profile to <code>admin</code> as documented in <code>README.md</code>.</li>
      </ol>
      <p className="privacy-note">Keep service-role credentials server-side only. Excel workbooks and environment files are ignored by Git.</p>
    </AuthShell>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string | string[] }>;
}) {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return <SetupNotice />;
  }
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) {
    if (isInvalidRefreshTokenError(authError)) {
      return <LoginForm message={sessionExpiredMessage} />;
    }
    if (!isAuthSessionMissingError(authError)) {
      console.error("Could not read the current Supabase session:", authError.message);
    }
  }
  // With no session cookies getUser reports an error, so the redirect's authError is read here too.
  if (authError || !authData.user) {
    const params = await searchParams;
    const authError = Array.isArray(params.authError) ? params.authError[0] : params.authError;
    const message = authError === "expired"
      ? "This sign-in link has expired or was already used. Request a new link or contact an administrator."
      : authError === "session"
        ? sessionExpiredMessage
        : authError
          ? "This sign-in link could not be verified. Request a new link or contact an administrator."
          : undefined;
    return <LoginForm message={message} />;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,email,display_name,role,is_super_admin")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not read the current profile:", profileError.message);
    return <LoginForm message="We could not load your profile. Please retry or contact an administrator." />;
  }
  if (!profile) {
    return (
      <AuthShell>
        <p className="eyebrow">ACCOUNT SETUP</p>
        <h1>Almost there</h1>
        <p className="muted">Your account is not assigned to a Solver Academy profile yet. Ask an administrator to review your access request.</p>
      </AuthShell>
    );
  }
  const { data: organizationPosition, error: organizationPositionError } = await supabase
    .rpc("current_member_org_position");
  if (organizationPositionError) {
    console.error("Could not read the current organization position:", organizationPositionError.message);
    return <LoginForm message="We could not verify your organization assignment. Please retry or contact an administrator." />;
  }
  return (
    <DashboardShell
      profile={{
        ...profile,
        role: profile.is_super_admin ? "super_admin" : profile.role,
        org_position: organizationPosition,
      }}
    />
  );
}
