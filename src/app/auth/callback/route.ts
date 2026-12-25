import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const otpTypes: EmailOtpType[] = ["signup", "invite", "magiclink", "recovery", "email_change", "email"];

function getDestination(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const type = searchParams.get("type");
  if (type === "invite") return new URL("/set-password", origin);
  if (type === "recovery") return new URL("/reset-password", origin);

  const nextPath = searchParams.get("next");
  if (nextPath?.startsWith("/") && !nextPath.startsWith("//")) {
    const candidate = new URL(nextPath, origin);
    if (candidate.origin === origin) return candidate;
  }
  return new URL("/", origin);
}

function getLinkError(errorCode?: string | null, errorDescription?: string | null) {
  const details = `${errorCode ?? ""} ${errorDescription ?? ""}`.toLowerCase();
  return details.includes("expired") ? "expired" : "invalid";
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const destination = getDestination(request);
  const redirectWithError = (authError: string) => {
    destination.searchParams.set("authError", authError);
    return NextResponse.redirect(destination);
  };

  const authError = searchParams.get("error");
  const authErrorCode = searchParams.get("error_code");
  if (authError || authErrorCode) {
    return redirectWithError(getLinkError(authErrorCode, searchParams.get("error_description")));
  }

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const otpType = searchParams.get("type");
  if (!code && !(tokenHash && otpType && otpTypes.includes(otpType as EmailOtpType))) {
    return redirectWithError("invalid");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({
          token_hash: tokenHash!,
          type: otpType as EmailOtpType,
        });
    if (error) {
      return redirectWithError(getLinkError(error.code, error.message));
    }
    return NextResponse.redirect(destination);
  } catch {
    console.error("Could not complete the Supabase auth callback.");
    return redirectWithError("invalid");
  }
}
