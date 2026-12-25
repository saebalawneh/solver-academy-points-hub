import { NextResponse } from "next/server";
import { z } from "zod";
import { databaseError, readJsonBody, requireUser } from "@/lib/api-auth";

const memberSchema = z.object({
  name: z.string().trim().min(2).max(100),
  department_id: z.string().uuid().nullable().optional(),
  org_position: z.string().trim().max(80).nullable().optional(),
  status: z.enum(["active", "inactive", "needs_review"]).default("active"),
});
const normalizedName = (name: string) =>
  name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");

export async function GET(request: Request) {
  const context = await requireUser();
  if ("response" in context) return context.response;
  const query = new URL(request.url).searchParams;
  const search = query.get("q")?.trim().slice(0, 100);
  let membersQuery = context.supabase
    .from("members")
    .select("id,name,normalized_name,department_id,org_position,status")
    .order("name");
  if (search) membersQuery = membersQuery.ilike("name", `%${search}%`);
  const { data: members, error } = await membersQuery;
  if (error) return databaseError("Could not load members.", error);
  const [departments, leaderboard] = await Promise.all([
    context.supabase.from("departments").select("id,name"),
    context.supabase.from("leaderboard_totals").select("member_id,total_points,overall_rank"),
  ]);
  if (departments.error) return databaseError("Could not load departments.", departments.error);
  const { data: rankingRows, error: leaderboardError } = leaderboard;
  if (leaderboardError) return databaseError("Could not load member rankings.", leaderboardError);
  const scores = new Map((rankingRows ?? []).map((row) => [row.member_id, row]));
  const departmentNames = new Map((departments.data ?? []).map((department) => [department.id, department.name]));
  return NextResponse.json(
    (members ?? []).map((member) => ({
      ...member,
      department: member.department_id ? departmentNames.get(member.department_id) ?? null : null,
      total_points: scores.get(member.id)?.total_points ?? 0,
      overall_rank: scores.get(member.id)?.overall_rank ?? null,
    })),
  );
}

export async function POST(request: Request) {
  const context = await requireUser(["admin"]);
  if ("response" in context) return context.response;
  const requestBody = await readJsonBody(request);
  if ("response" in requestBody) return requestBody.response;
  const body = memberSchema.safeParse(requestBody.body);
  if (!body.success) return NextResponse.json({ error: "Invalid member details.", details: body.error.flatten() }, { status: 400 });
  const { data, error } = await context.supabase
    .from("members")
    .insert({
      ...body.data,
      normalized_name: normalizedName(body.data.name),
    })
    .select("id,name,normalized_name,department_id,org_position,status")
    .single();
  if (error) return databaseError("Could not create member. Check for an existing member with the same normalized name.", error);
  return NextResponse.json(data, { status: 201 });
}
