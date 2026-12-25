import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const confirmationSchema = z.object({
  matched_member_id: z.string().uuid(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid organization assignment id." }, { status: 400 });
  }
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = confirmationSchema.safeParse(requestBody.body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Select a valid member identity.", details: parsed.error.flatten() }, { status: 400 });
  }
  const { error } = await context.supabase.rpc("confirm_organization_assignment", {
    target_assignment_id: id,
    target_member_id: parsed.data.matched_member_id,
  });
  if (error) return databaseError("Could not confirm the organization identity.", error);
  return NextResponse.json({ ok: true });
}
