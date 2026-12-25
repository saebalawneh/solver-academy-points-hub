import Link from "next/link";
import { AuthShell } from "@/components/brand";
import { RequestAccessForm } from "@/components/request-access-form";

export default function RequestAccessPage() {
  return (
    <AuthShell>
      <Link className="back-link" href="/">← Back to sign in</Link>
      <p className="eyebrow">SOLVER ACADEMY</p>
      <h1>Request access</h1>
      <p className="muted">An administrator will review your request before an invitation is sent.</p>
      <RequestAccessForm />
    </AuthShell>
  );
}
