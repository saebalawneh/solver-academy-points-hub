import Link from "next/link";
import { AuthShell } from "@/components/brand";
import { ForgotPasswordForm } from "@/components/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <AuthShell>
      <Link className="back-link" href="/">← Back to sign in</Link>
      <p className="eyebrow">ACCOUNT RECOVERY</p>
      <h1>Forgot your password?</h1>
      <p className="muted">Enter the email address for your account and we will send a secure recovery link.</p>
      <ForgotPasswordForm />
    </AuthShell>
  );
}
