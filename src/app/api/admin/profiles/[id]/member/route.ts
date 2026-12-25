import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const linkSchema = z.strictObject({ member_id: z.string().uuid().nullable() });

// Links a sign-in account to a roster member (members.auth_user_id).
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid profile id." }, { status: 400 });
  }
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = linkSchema.safeParse(requestBody.body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid member link." }, { status: 400 });
  const memberId = parsed.data.member_id;

  const { data: account, error: accountError } = await context.supabase
    .from("profiles")
    .select("id,role,is_super_admin")
    .eq("id", id)
    .maybeSingle();
  if (accountError) return databaseError("Could not load the account.", accountError);
  if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  if (account.is_super_admin && context.profile.role !== "super_admin") {
    return NextResponse.json({ error: "Only a Super Admin can change a Super Admin's member link." }, { status: 403 });
  }

  // Signed-in users may not read or filter on members.auth_user_id. Read it with the server key, and
  // write with the administrator's own session so row security and the audit log still apply.
  const serverRead = createSupabaseAdminClient();
  const { data: current, error: currentError } = await serverRead
    .from("members")
    .select("id")
    .eq("auth_user_id", id)
    .maybeSingle();
  if (currentError) return databaseError("Could not load the current member link.", currentError);
  if ((current?.id ?? null) === memberId) return NextResponse.json({ ok: true });

  if (memberId) {
    const { data: member, error: memberError } = await serverRead
      .from("members")
      .select("id,org_position,auth_user_id")
      .eq("id", memberId)
      .maybeSingle();
    if (memberError) return databaseError("Could not load the member.", memberError);
    if (!member) return NextResponse.json({ error: "Member not found." }, { status: 404 });
    if (member.auth_user_id) {
      return NextResponse.json({ error: "This member is already linked to another account." }, { status: 409 });
    }
    // A linked Founder loses every admin and manager permission, so never link one to such an account.
    if (member.org_position === "Founder" && (account.role !== "member" || account.is_super_admin)) {
      return NextResponse.json({ error: "A Founder can only be linked to a plain member account." }, { status: 400 });
    }
  }

  // auth_user_id is unique, so release this account's current member before linking the new one.
  if (current) {
    const { error: unlinkError } = await context.supabase
      .from("members")
      .update({ auth_user_id: null })
      .eq("id", current.id);
    if (unlinkError) return databaseError("Could not remove the current member link.", unlinkError);
  }
  if (!memberId) return NextResponse.json({ ok: true });

  const { data: linked, error: linkError } = await context.supabase
    .from("members")
    .update({ auth_user_id: id })
    .eq("id", memberId)
    .select("id")
    .maybeSingle();
  if (linkError) return databaseError("Could not link the member.", linkError);
  if (!linked) return NextResponse.json({ error: "The member was not linked. Refresh and try again." }, { status: 409 });
  return NextResponse.json({ ok: true });
}
