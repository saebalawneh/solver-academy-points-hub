import { NextResponse } from "next/server";
import type { AppRole } from "@/lib/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export function isAdminRole(role: AppRole) {
  return role === "admin" || role === "super_admin";
}

type PointPermissionContext = {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: { id: string };
  profile: { id: string; role: AppRole; org_position: string | null };
};

export async function canManagePointTransaction(
  context: PointPermissionContext,
  memberId: string,
) {
  const { data, error } = await context.supabase.rpc(
    "can_manage_point_transaction",
    { target_member_id: memberId },
  );
  return { allowed: data === true, error };
}

export async function requireUser(allowedRoles?: AppRole[]) {
  const supabase = await createSupabaseServerClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return {
      response: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    } as const;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,email,display_name,role,is_super_admin")
    .eq("id", authData.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not load authenticated profile:", profileError.message);
    return {
      response: NextResponse.json({ error: "Could not verify account permissions." }, { status: 500 }),
    } as const;
  }
  if (!profile) {
    return {
      response: NextResponse.json({ error: "This account is awaiting administrator setup." }, { status: 403 }),
    } as const;
  }
  const effectiveRole: AppRole = profile.is_super_admin ? "super_admin" : profile.role as AppRole;
  const { data: organizationPosition, error: organizationPositionError } = await supabase
    .rpc("current_member_org_position");
  if (organizationPositionError) {
    console.error("Could not load authenticated organization position:", organizationPositionError.message);
    return {
      response: NextResponse.json({ error: "Could not verify organization permissions." }, { status: 500 }),
    } as const;
  }
  const effectiveProfile = {
    ...profile,
    role: effectiveRole,
    org_position: organizationPosition,
  };
  const founderWithElevatedApplicationRole = organizationPosition === "Founder" &&
    (effectiveRole === "admin" || effectiveRole === "super_admin" || effectiveRole === "manager");
  if (
    allowedRoles &&
    (
      founderWithElevatedApplicationRole ||
      (!allowedRoles.includes(effectiveRole) &&
        !(effectiveRole === "super_admin" && allowedRoles.includes("admin")))
    )
  ) {
    return { response: NextResponse.json({ error: "You do not have permission for this action." }, { status: 403 }) } as const;
  }

  return { supabase, user: authData.user, profile: effectiveProfile } as const;
}

export function databaseError(message: string, error: { message: string }) {
  console.error(`${message}:`, error.message);
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function readJsonBody(request: Request) {
  try {
    return { body: await request.json() } as const;
  } catch (error) {
    if (!(error instanceof SyntaxError)) console.error("Could not read request body:", error);
    return {
      response: NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 }),
    } as const;
  }
}
