import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const [profiles, assignments, departments, members] = await Promise.all([
    context.supabase
      .from("profiles")
      .select("id,email,display_name,role,is_super_admin")
      .order("display_name"),
    context.supabase.from("profile_departments").select("profile_id,department_id"),
    context.supabase.from("departments").select("id,name").order("name"),
    // Signed-in users may not read members.auth_user_id, so read it server-side after the admin check.
    createSupabaseAdminClient().from("members").select("id,name,org_position,auth_user_id").order("name"),
  ]);
  if (profiles.error) return databaseError("Could not load account profiles.", profiles.error);
  if (assignments.error) return databaseError("Could not load manager department assignments.", assignments.error);
  if (departments.error) return databaseError("Could not load departments for account management.", departments.error);
  if (members.error) return databaseError("Could not load members for account linking.", members.error);
  return NextResponse.json({
    profiles: profiles.data ?? [],
    assignments: assignments.data ?? [],
    departments: departments.data ?? [],
    members: members.data ?? [],
  });
}
