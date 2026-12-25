// Runs every migration on a real Postgres (PGlite) and checks the access rules as signed-in users.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const db = new PGlite({ extensions: { pgcrypto } });

const admin = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const head = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const unlinked = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let headMember, teammate, outsider;

// A minimal stand-in for the parts of Supabase that the migrations depend on.
const supabaseStub = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role authenticator nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create table auth.sessions (id uuid primary key, user_id uuid, not_after timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select current_user::text $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  grant usage on schema auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

async function as(userId, sql) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${userId}',false);`);
  try {
    return { rows: (await db.query(sql)).rows };
  } catch (error) {
    return { error: error.message };
  } finally {
    await db.exec("reset role");
  }
}

const addPoints = (userId, memberId, actor) => as(userId, `
  insert into public.point_transactions
    (member_id, member_name_as_entered, activity, points, transaction_date, approval_status, approved_by, review_status)
  values ('${memberId}', 'x', 'Test', 5, current_date, 'Approved', '${actor}', 'clear')
  returning id`);

const total = async (memberId) => Number((await db.query(
  `select total_points from public.leaderboard_totals where member_id = '${memberId}'`,
)).rows[0].total_points);

before(async () => {
  await db.exec(supabaseStub);
  for (const file of readdirSync(resolve(root, "supabase/migrations")).sort()) {
    await db.exec(read(`supabase/migrations/${file}`));
  }
  await db.exec(read("supabase/seed.sql"));
  const id = async (name) => (await db.query(`select id from public.members where name = '${name}'`)).rows[0].id;
  [headMember, teammate, outsider] = [await id("Alex Morgan"), await id("Jamie Carter"), await id("Taylor Reed")];
  await db.exec(`
    insert into auth.users (id, email) values
      ('${admin}', 'admin@example.test'), ('${head}', 'head@example.test'), ('${unlinked}', 'unlinked@example.test');
    update public.profiles set role = 'admin', is_super_admin = true, display_name = 'Admin' where id = '${admin}';
    update public.profiles set role = 'manager', display_name = 'Head' where id in ('${head}', '${unlinked}');
    insert into public.profile_departments (profile_id, department_id)
      select p.id, d.id from public.profiles p, public.departments d
      where p.role = 'manager' and d.name = 'Technical';
    update public.members set auth_user_id = '${head}' where id = '${headMember}';
  `);
});

test("a manager can award points inside their department", async () => {
  assert.equal((await addPoints(head, teammate, "Head")).rows?.length, 1);
});

test("a manager cannot award points outside their department", async () => {
  assert.match((await addPoints(head, outsider, "Head")).error, /row-level security/);
});

test("a manager cannot award points to themself", async () => {
  assert.match((await addPoints(head, headMember, "Head")).error, /row-level security/);
});

test("a manager account that is not linked to a member cannot award points", async () => {
  assert.match((await addPoints(unlinked, teammate, "Head")).error, /row-level security/);
});

test("cancelled points leave the ranking, can be restored, and are audited", async () => {
  const start = await total(teammate);
  const [{ id }] = (await addPoints(admin, teammate, "Admin")).rows;
  const set = (status, by) => as(admin, `update public.point_transactions
    set approval_status = '${status}', approved_by = ${by} where id = '${id}' returning id`);
  assert.equal(await total(teammate), start + 5);
  await set("Rejected", "null");
  assert.equal(await total(teammate), start);
  await set("Approved", "'Admin'");
  assert.equal(await total(teammate), start + 5);
  const audits = (await db.query(`select actor_id from public.audit_logs
    where entity_type = 'point_transactions' and action = 'update'`)).rows;
  assert.deepEqual(audits.map((row) => row.actor_id), [admin, admin]);
});
