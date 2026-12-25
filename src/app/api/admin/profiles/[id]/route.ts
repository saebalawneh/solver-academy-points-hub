import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const profileAccessSchema = z.object({
  role: z.enum(["admin", "manager", "member"]),
  is_super_admin: z.boolean(),
  department_ids: z.array(z.string().uuid()).max(20),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid profile id." }, { status: 400 });
  }
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const parsed = profileAccessSchema.safeParse(requestBody.body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid profile access settings.", details: parsed.error.flatten() }, { status: 400 });
  }
  if (parsed.data.is_super_admin && parsed.data.role !== "admin") {
    return NextResponse.json({ error: "A Super Admin must have the admin role." }, { status: 400 });
  }
  if (parsed.data.role !== "manager" && parsed.data.department_ids.length) {
    return NextResponse.json({ error: "Only managers can have department assignments." }, { status: 400 });
  }
  if (parsed.data.role === "manager" && !parsed.data.department_ids.length) {
    return NextResponse.json({ error: "Assign at least one department to a manager." }, { status: 400 });
  }
  const { error } = await context.supabase.rpc("set_profile_access", {
    target_profile_id: id,
    target_role: parsed.data.role,
    target_is_super_admin: parsed.data.is_super_admin,
    target_department_ids: parsed.data.department_ids,
  });
  if (error) return databaseError("Could not update account permissions.", error);
  return NextResponse.json({ ok: true });
}
