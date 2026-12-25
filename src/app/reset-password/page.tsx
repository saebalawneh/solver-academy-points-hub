import { PasswordFlowPage } from "@/components/password-flow-page";

export default function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string | string[] }>;
}) {
  return <PasswordFlowPage mode="reset" searchParams={searchParams} />;
}
