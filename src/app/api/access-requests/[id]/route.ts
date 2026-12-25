import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const reviewSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  review_note: z.string().trim().max(500).nullable().optional(),
});
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid access request id." }, { status: 400 });
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = reviewSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid access request review.", details: parsed.error.flatten() }, { status: 400 });
  const { data: accessRequest, error: requestError } = await context.supabase
    .from("access_requests")
    .select("id,full_name,email,department,requested_role,status")
    .eq("id", id)
    .maybeSingle();
  if (requestError) return databaseError("Could not load access request.", requestError);
  if (!accessRequest) return NextResponse.json({ error: "Access request not found." }, { status: 404 });
  if (accessRequest.status !== "pending") return NextResponse.json({ error: "This request has already been reviewed." }, { status: 409 });

  if (parsed.data.status === "approved") {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ error: "Server-side invitation credentials are not configured." }, { status: 503 });
    }
    let managerDepartmentId: string | null = null;
    if (accessRequest.requested_role === "manager") {
      if (!accessRequest.department) {
        return NextResponse.json({ error: "A manager request must name an existing department before approval." }, { status: 400 });
      }
      const { data: department, error: departmentError } = await context.supabase
        .from("departments")
        .select("id")
        .eq("name", accessRequest.department)
        .maybeSingle();
      if (departmentError) return databaseError("Could not verify the manager department.", departmentError);
      if (!department) {
        return NextResponse.json({ error: "The requested department does not match an existing department." }, { status: 400 });
      }
      managerDepartmentId = department.id;
    }

    const adminClient = createSupabaseAdminClient();
    const invitationRedirect = new URL(
      "/auth/callback",
      process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin,
    );
    invitationRedirect.searchParams.set("next", "/set-password");
    const { data: invite, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(
      accessRequest.email,
      {
        data: { full_name: accessRequest.full_name },
        redirectTo: invitationRedirect.toString(),
      },
    );
    if (inviteError) {
      console.error("Could not send access invitation:", inviteError.message);
      return NextResponse.json({ error: "Could not invite this account. Check Supabase email settings and whether the user already exists." }, { status: 502 });
    }
    const { error: accessError } = await context.supabase.rpc("set_profile_access", {
      target_profile_id: invite.user.id,
      target_role: accessRequest.requested_role,
      target_is_super_admin: false,
      target_department_ids: managerDepartmentId ? [managerDepartmentId] : [],
    });
    if (accessError) return databaseError("Invitation was sent, but the account role could not be assigned.", accessError);

  }

  const { data, error } = await context.supabase
    .from("access_requests")
    .update({
      status: parsed.data.status,
      review_note: parsed.data.review_note || null,
      reviewed_by: context.profile.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("status", "pending")
    .select("id,status,reviewed_at")
    .maybeSingle();
  if (error) return databaseError("Could not update access request.", error);
  if (!data) return NextResponse.json({ error: "This request was already reviewed." }, { status: 409 });
  return NextResponse.json(data);
}
