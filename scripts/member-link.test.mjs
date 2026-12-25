// Offline tests of the account-to-member link route. The auth boundary and database are stubbed.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import ts from "typescript";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localRequire = createRequire(import.meta.url);
const accountId = "11111111-1111-4111-8111-111111111111";
const memberId = "22222222-2222-4222-8222-222222222222";

async function run({ account, member, current = null, body = { member_id: memberId }, actorRole = "super_admin" }) {
  const source = await readFile(resolve(projectRoot, "src/app/api/admin/profiles/[id]/member/route.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const updates = [];
  // session = the administrator's own client, which may not read or filter on auth_user_id.
  const client = (session) => ({
    from(table) {
      let update, filter;
      const query = {
        select(columns) { if (session) assert.doesNotMatch(columns, /auth_user_id/); return query; },
        eq(column) { if (session) assert.notEqual(column, "auth_user_id"); filter = column; return query; },
        update(values) { assert.ok(session, "writes must use the administrator's session"); update = values; updates.push(values); return query; },
        maybeSingle: async () => ({
          data: update ? { id: memberId } : table === "profiles" ? account : filter === "auth_user_id" ? current : member,
          error: null,
        }),
        then: (done) => done({ error: null }),
      };
      return query;
    },
  });
  const handler = {};
  compileFunction(outputText, ["exports", "require"])(handler, (name) => {
    if (name === "@/lib/api-auth") {
      return {
        requireUser: async (roles) => {
          assert.deepEqual(roles, ["admin"]);
          return { supabase: client(true), profile: { role: actorRole } };
        },
        readJsonBody: async (request) => ({ body: await request.json() }),
        databaseError: () => new Response(null, { status: 500 }),
      };
    }
    if (name === "@/lib/supabase/admin") return { createSupabaseAdminClient: () => client(false) };
    return localRequire(name);
  });
  const response = await handler.PUT(
    new Request("https://local.invalid", { method: "PUT", body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: accountId }) },
  );
  return { status: response.status, updates };
}

const plain = { id: accountId, role: "member", is_super_admin: false };
const free = { id: memberId, org_position: "Head", auth_user_id: null };

test("links a free member after releasing the account's current one", async () => {
  assert.deepEqual(await run({ account: plain, member: free, current: { id: "old-member" } }), {
    status: 200,
    updates: [{ auth_user_id: null }, { auth_user_id: accountId }],
  });
});

test("removes a link", async () => {
  assert.deepEqual(await run({ account: plain, current: { id: "old-member" }, body: { member_id: null } }), {
    status: 200,
    updates: [{ auth_user_id: null }],
  });
});

test("refuses without writing", async () => {
  const founder = { ...free, org_position: "Founder" };
  const cases = [
    [409, { account: plain, member: { ...free, auth_user_id: "someone-else" } }],
    [400, { account: { ...plain, role: "admin", is_super_admin: true }, member: founder }],
    [400, { account: { ...plain, role: "manager" }, member: founder }],
    [403, { account: { ...plain, role: "admin", is_super_admin: true }, member: free, actorRole: "admin" }],
    [404, { account: null, member: free }],
    [400, { account: plain, member: free, body: {} }],
  ];
  for (const [status, input] of cases) {
    assert.deepEqual(await run(input), { status, updates: [] });
  }
});

test("links a Founder to a plain member account", async () => {
  assert.equal((await run({ account: plain, member: { ...free, org_position: "Founder" } })).status, 200);
});
