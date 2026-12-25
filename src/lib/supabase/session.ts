import { isAuthApiError } from "@supabase/supabase-js";

const invalidRefreshTokenCodes = new Set([
  "refresh_token_not_found",
  "refresh_token_already_used",
  "session_expired",
]);

export function isInvalidRefreshTokenError(error: unknown): boolean {
  return isAuthApiError(error) &&
    (invalidRefreshTokenCodes.has(error.code ?? "") ||
      /^invalid refresh token:\s*refresh token (?:not found|already used|expired)$/i.test(error.message));
}

export function getSupabaseAuthCookieName(supabaseUrl: string): string {
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  return `sb-${projectRef}-auth-token`;
}
