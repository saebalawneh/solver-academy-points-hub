import { PasswordFlowPage } from "@/components/password-flow-page";

export default function SetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ authError?: string | string[] }>;
}) {
  return <PasswordFlowPage mode="set" searchParams={searchParams} />;
}
