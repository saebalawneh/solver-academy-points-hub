import { NextResponse } from "next/server";
import { databaseError, requireUser } from "@/lib/api-auth";

export async function GET() {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;

  const [assignments, members, departments] = await Promise.all([
    context.supabase
      .from("organization_assignments")
      .select("id,source_key,official_name,department_id,org_position,is_founder,access_role,match_status,matched_member_id,candidate_member_ids,candidate_workbook_names,review_note")
      .order("official_name"),
    context.supabase.from("members").select("id,name,department_id,org_position,status").order("name"),
    context.supabase.from("departments").select("id,name").order("name"),
  ]);
  if (assignments.error) return databaseError("Could not load official organization assignments.", assignments.error);
  if (members.error) return databaseError("Could not load members for identity review.", members.error);
  if (departments.error) return databaseError("Could not load departments for identity review.", departments.error);

  return NextResponse.json({
    assignments: assignments.data ?? [],
    members: members.data ?? [],
    departments: departments.data ?? [],
  });
}
