// Offline regression tests: Proxy, the sign-in page and the public access-request POST.
// Real source is transpiled and executed. The authentication tests at the end use the real
// Next.js and Supabase libraries with a faked fetch. No network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import ts from "typescript";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localRequire = createRequire(import.meta.url);
const path = (relative) => resolve(projectRoot, relative);

async function load(relative, mocks = {}, env = {}) {
  const source = await readFile(path(relative), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: relative,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require", "process"])(
    exports,
    (name) => mocks[name] ?? localRequire(name),
    { env },
  );
  return exports;
}

test("Proxy lives only at src/proxy.ts, beside the app directory", () => {
  assert.ok(existsSync(path("src/app")));
  assert.ok(existsSync(path("src/proxy.ts")), "src/proxy.ts is missing");
  for (const stray of ["proxy.ts", "proxy.js", "middleware.ts", "middleware.js", "src/middleware.ts", "src/middleware.js"]) {
    assert.ok(!existsSync(path(stray)), `unexpected ${stray}`);
  }
});

const supabaseEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "https://offlineref.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "offline-anon",
};
const authCookie = "sb-offlineref-auth-token";

// getUser optionally rotates cookies (as a token refresh does) and returns `error`.
async function runProxy({ url = "/", method = "GET", accept = "text/html", env = supabaseEnv, rotate = [], error = null } = {}) {
  const { NextRequest } = localRequire("next/server");
  const session = await load("src/lib/supabase/session.ts");
  let clients = 0;
  const createServerClient = (_url, _key, { cookies }) => {
    clients += 1;
    return {
      auth: {
        getUser: async () => {
          if (rotate.length) cookies.setAll(rotate);
          return { data: { user: null }, error };
        },
      },
    };
  };
  const proxyPath = existsSync(path("src/proxy.ts")) ? "src/proxy.ts" : "proxy.ts";
  const proxyModule = await load(proxyPath, {
    "@supabase/ssr": { createServerClient },
    "@/lib/supabase/session": session,
  }, env);
  const request = new NextRequest(new URL(url, "https://app.invalid"), {
    method,
    headers: { accept, cookie: `${authCookie}.0=old; ${authCookie}.1=old; unrelated=keep` },
  });
  return { response: await proxyModule.proxy(request), request, proxyModule, clients };
}

async function invalidRefreshToken() {
  const { AuthApiError } = localRequire("@supabase/supabase-js");
  return new AuthApiError("Invalid Refresh Token: Refresh Token Not Found", 400, "refresh_token_not_found");
}

test("Proxy uses the named `proxy` export with its static-asset matcher", async () => {
  const { proxyModule } = await runProxy();
  assert.equal(typeof proxyModule.proxy, "function");
  assert.equal(proxyModule.middleware, undefined);
  assert.deepEqual(proxyModule.config.matcher, [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ]);
});

test("Proxy passes through without creating a client when Supabase is not configured", async () => {
  const { response, clients } = await runProxy({ env: {} });
  assert.equal(clients, 0);
  assert.equal(response.headers.get("x-middleware-next"), "1");
});

test("Proxy writes refreshed session cookies to both the request and the response", async () => {
  const { response, request } = await runProxy({
    rotate: [{ name: `${authCookie}.0`, value: "new", options: { path: "/", maxAge: 60 } }],
  });
  assert.equal(request.cookies.get(`${authCookie}.0`).value, "new");
  assert.equal(response.cookies.get(`${authCookie}.0`).value, "new");
  assert.equal(response.headers.get("x-middleware-next"), "1");
});

test("Proxy redirects a page load with an invalid refresh token and expires only auth cookies", async () => {
  const { response } = await runProxy({ url: "/dashboard", error: await invalidRefreshToken() });
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "https://app.invalid/?authError=session");
  for (const name of [`${authCookie}.0`, `${authCookie}.1`]) {
    assert.equal(response.cookies.get(name).value, "");
    assert.equal(response.cookies.get(name).maxAge, 0);
  }
  assert.equal(response.cookies.get("unrelated"), undefined);
});

test("Proxy expires auth cookies without redirecting API requests", async () => {
  const { response } = await runProxy({ url: "/api/dashboard", error: await invalidRefreshToken() });
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("x-middleware-next"), "1");
  assert.equal(response.cookies.get(`${authCookie}.0`).maxAge, 0);
});

const submission = {
  full_name: "Offline Applicant",
  email: "applicant@example.invalid",
  department: "",
  requested_role: "member",
  message: "private note",
};

// Models anonymous access: INSERT is granted, but reading the row back is denied.
async function postAccessRequest({ body = submission, env = supabaseEnv, insertError = null } = {}) {
  const calls = { inserts: [], selects: 0 };
  const denied = { data: null, error: { code: "42501", message: "permission denied for table access_requests" } };
  const createSupabaseServerClient = async () => ({
    from: (table) => ({
      insert: (row) => {
        calls.inserts.push({ table, row });
        return {
          select: () => {
            calls.selects += 1;
            return { single: async () => denied };
          },
          then: (onFulfilled, onRejected) =>
            Promise.resolve({ data: null, error: insertError }).then(onFulfilled, onRejected),
        };
      },
    }),
  });
  const server = { createSupabaseServerClient };
  const apiAuth = await load("src/lib/api-auth.ts", { "@/lib/supabase/server": server });
  const route = await load("src/app/api/access-requests/route.ts", {
    "@/lib/api-auth": apiAuth,
    "@/lib/supabase/server": server,
  }, env);
  const response = await route.POST(new Request("https://app.invalid/api/access-requests", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
  return { response, calls };
}

test("access-request POST succeeds with INSERT-only access and returns no personal data", async () => {
  const { response, calls } = await postAccessRequest();
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { status: "pending" });
  assert.equal(calls.selects, 0, "the inserted row must not be read back");
  assert.deepEqual(calls.inserts, [{
    table: "access_requests",
    row: { ...submission, department: null },
  }]);
});

test("access-request POST keeps its validation and error responses", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const body of ["not json", { ...submission, email: "nope" }, { ...submission, requested_role: "admin" }]) {
    const { response, calls } = await postAccessRequest({ body });
    assert.equal(response.status, 400);
    assert.equal(calls.inserts.length, 0);
  }

  const unconfigured = await postAccessRequest({ env: {} });
  assert.equal(unconfigured.response.status, 503);
  assert.equal(unconfigured.calls.inserts.length, 0);

  const duplicate = await postAccessRequest({ insertError: { code: "23505", message: "duplicate key" } });
  assert.equal(duplicate.response.status, 409);
  assert.deepEqual(await duplicate.response.json(), { error: "There is already a pending request for this email." });

  const failed = await postAccessRequest({ insertError: { code: "42501", message: "private details" } });
  assert.equal(failed.response.status, 500);
  assert.deepEqual(await failed.response.json(), { error: "Could not submit access request." });
});

// --- Authentication with the real libraries; only fetch is faked ---

const appOrigin = "https://app.invalid";
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", email: "user@example.invalid" };
const verifierCookie = /-code-verifier(\.\d+)?$/;
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

function session(refreshToken, expiresIn) {
  const expires_at = Math.floor(Date.now() / 1000) + expiresIn;
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, exp: expires_at })}.sig`;
  return { access_token, refresh_token: refreshToken, token_type: "bearer", expires_in: 3600, expires_at, user };
}
const sessionCookie = (value) => `base64-${b64(value)}`;
const staleCookies = () => new Map([[authCookie, sessionCookie(session("revoked", -60))], ["unrelated", "keep"]]);

// Refreshing always fails as revoked; the code and one-time-token exchanges succeed.
function fakeSupabase(t) {
  const requests = [];
  let challenge;
  t.mock.method(console, "warn", () => {});
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(String(input));
    const body = init.body ? JSON.parse(init.body) : undefined;
    const grant = url.searchParams.get("grant_type");
    requests.push({ url, body, key: grant ? `${url.pathname}:${grant}` : url.pathname });
    const reply = (status, data) => new Response(JSON.stringify(data), {
      status,
      headers: { "content-type": "application/json", "x-supabase-api-version": "2024-01-01" },
    });
    assert.equal(url.origin, supabaseEnv.NEXT_PUBLIC_SUPABASE_URL);
    switch (requests.at(-1).key) {
      case "/auth/v1/recover":
        challenge = body.code_challenge;
        return reply(200, {});
      case "/auth/v1/token:refresh_token":
        return reply(400, { code: "refresh_token_not_found", message: "Invalid Refresh Token: Refresh Token Not Found" });
      case "/auth/v1/token:pkce":
        return createHash("sha256").update(body.code_verifier).digest("base64url") === challenge
          ? reply(200, session("fresh", 3600))
          : reply(400, { code: "bad_code_verifier", message: "code verifier mismatch" });
      case "/auth/v1/verify":
        return reply(200, session("fresh", 3600));
      case "/auth/v1/user":
        return reply(200, user);
      case "/rest/v1/profiles":
        return reply(200, [{ id: user.id, email: user.email, display_name: "User", role: "member", is_super_admin: false }]);
      case "/rest/v1/rpc/current_member_org_position":
        return reply(200, "Member");
      default:
        return reply(404, { message: "unexpected request" });
    }
  });
  return { requests, sent: (key) => requests.filter((request) => request.key === key) };
}

const cookieHeader = (jar) => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
function incoming(url, jar, { method = "GET", accept = "text/html" } = {}) {
  const { NextRequest } = localRequire("next/server");
  return new NextRequest(new URL(url, appOrigin), { method, headers: { accept, cookie: cookieHeader(jar) } });
}
function applyToBrowser(jar, cookies) {
  for (const { name, value, maxAge, options } of cookies) {
    if (!value || (maxAge ?? options?.maxAge) === 0) jar.delete(name);
    else jar.set(name, value);
  }
  return jar;
}
// The cookies the app receives after Proxy passes a request on.
const forwardedCookies = (response) => new Map(
  (response.headers.get("x-middleware-request-cookie") ?? "").split("; ").filter(Boolean)
    .map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]),
);

async function realProxy(url, jar, options) {
  const helpers = await load("src/lib/supabase/session.ts");
  const { proxy } = await load("src/proxy.ts", { "@/lib/supabase/session": helpers }, supabaseEnv);
  return proxy(incoming(url, jar, options));
}

async function serverClientModule(jar, set) {
  return load("src/lib/supabase/server.ts", {
    "next/headers": { cookies: async () => ({ getAll: () => incoming("/", jar).cookies.getAll(), set }) },
  }, supabaseEnv);
}

async function realCallback(url, jar) {
  const written = [];
  const server = await serverClientModule(jar, (name, value, options) => written.push({ name, value, options }));
  const route = await load("src/app/auth/callback/route.ts", { "@/lib/supabase/server": server });
  return { response: await route.GET(incoming(url, jar)), written };
}

async function homePage(searchParams, jar = new Map()) {
  const LoginForm = () => null;
  const DashboardShell = () => null;
  const page = await load("src/app/page.tsx", {
    "@/components/brand": { AuthShell: () => null },
    "@/components/login-form": { LoginForm },
    "@/components/dashboard-shell": { DashboardShell },
    "@/lib/supabase/server": await serverClientModule(jar, () => {
      throw new Error("Server Components cannot write cookies");
    }),
    "@/lib/supabase/session": await load("src/lib/supabase/session.ts"),
  }, supabaseEnv);
  const element = await page.default({ searchParams: Promise.resolve(searchParams) });
  return { view: element.type === LoginForm ? "login" : element.type === DashboardShell ? "dashboard" : "other", message: element.props.message };
}

// Request a reset link with the real browser client, which stores the PKCE verifier cookies.
async function requestResetLink(supabase, jar) {
  const { createBrowserClient } = localRequire("@supabase/ssr");
  const browser = createBrowserClient(supabaseEnv.NEXT_PUBLIC_SUPABASE_URL, supabaseEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    isSingleton: false,
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (cookies) => applyToBrowser(jar, cookies),
    },
  });
  const { error } = await browser.auth.resetPasswordForEmail(user.email, {
    redirectTo: `${appOrigin}/auth/callback?next=%2Freset-password`,
  });
  assert.equal(error, null);
  const link = new URL(supabase.sent("/auth/v1/recover")[0].url.searchParams.get("redirect_to"));
  link.searchParams.set("code", "one-time-code");
  return link;
}

const verifiers = (jar) => [...jar].filter(([name]) => verifierCookie.test(name));

function assertPassedThrough(response) {
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("x-middleware-rewrite"), null);
  assert.equal(response.headers.get("x-middleware-next"), "1");
}

test("a stale session does not stop a reset link from completing on /auth/callback", async (t) => {
  const supabase = fakeSupabase(t);
  const jar = new Map();
  const link = await requestResetLink(supabase, jar);
  for (const [name, value] of staleCookies()) jar.set(name, value);
  const pending = verifiers(jar);
  assert.ok(pending.length > 0, "the reset request must leave a verifier cookie");

  const passed = await realProxy(link.href, jar);
  assertPassedThrough(passed);
  const forwarded = forwardedCookies(passed);
  assert.equal(forwarded.get(authCookie), "");
  assert.deepEqual(verifiers(forwarded), pending);
  assert.deepEqual(passed.cookies.getAll().map(({ name, maxAge }) => [name, maxAge]), [[authCookie, 0]]);

  applyToBrowser(jar, passed.cookies.getAll());
  const { response, written } = await realCallback(link.href, forwarded);
  assert.equal(response.headers.get("location"), `${appOrigin}/reset-password`);
  assert.equal(supabase.sent("/auth/v1/token:pkce")[0].body.auth_code, "one-time-code");
  applyToBrowser(jar, written);
  assert.ok(jar.get(authCookie), "the new session is stored");
  // On the server the library removes the verifier it used; its flow bookkeeping cookies remain.
  assert.ok(!jar.has(`${authCookie}-code-verifier`), "the used verifier is removed");
});

test("a stale session does not stop an invitation token from reaching /auth/callback", async (t) => {
  const supabase = fakeSupabase(t);
  const url = "/auth/callback?token_hash=invite-hash&type=invite&next=%2Fset-password";
  const passed = await realProxy(url, staleCookies());
  assertPassedThrough(passed);
  const { response, written } = await realCallback(url, forwardedCookies(passed));
  assert.equal(response.headers.get("location"), `${appOrigin}/set-password`);
  const [verify] = supabase.sent("/auth/v1/verify");
  assert.equal(verify.body.token_hash, "invite-hash");
  assert.equal(verify.body.type, "invite");
  assert.ok(written.some(({ name, value }) => name === authCookie && value));
});

test("a stale session is cleared without redirecting /request-access or API requests", async (t) => {
  fakeSupabase(t);
  for (const [url, options] of [
    ["/request-access", undefined],
    ["/api/dashboard", { accept: "application/json" }],
    ["/api/access-requests", { method: "POST", accept: "*/*" }],
  ]) {
    const stale = session("revoked", -60);
    const whole = sessionCookie(stale);
    const jar = new Map([
      [`${authCookie}.0`, whole.slice(0, 40)],
      [`${authCookie}.1`, whole.slice(40)],
      [`${authCookie}-code-verifier`, `base64-${b64("pending-verifier")}`],
      ["sb-otherref-auth-token", "other-project"],
      ["unrelated", "keep"],
    ]);
    const response = await realProxy(url, jar, options);
    assertPassedThrough(response);
    applyToBrowser(jar, response.cookies.getAll());
    assert.deepEqual([...jar.keys()], [`${authCookie}-code-verifier`, "sb-otherref-auth-token", "unrelated"], url);
  }
});

test("a stale session still redirects protected pages, and the sign-in page says why", async (t) => {
  fakeSupabase(t);
  for (const url of ["/", "/reset-password", "/set-password"]) {
    const jar = staleCookies();
    const response = await realProxy(url, jar);
    assert.equal(response.status, 307, url);
    assert.equal(response.headers.get("location"), `${appOrigin}/?authError=session`);
    applyToBrowser(jar, response.cookies.getAll());
    assert.deepEqual([...jar.keys()], ["unrelated"]);

    const next = new URL(response.headers.get("location"));
    const page = await homePage(Object.fromEntries(next.searchParams), jar);
    assert.equal(page.view, "login");
    assert.equal(page.message, "Your session has expired or is no longer valid. Please sign in again.");
  }
});

test("Proxy leaves cookies alone for anonymous visitors and valid sessions", async (t) => {
  fakeSupabase(t);
  for (const jar of [new Map([["unrelated", "keep"]]), new Map([[authCookie, sessionCookie(session("valid", 3600))]])]) {
    const response = await realProxy("/", jar);
    assertPassedThrough(response);
    assert.deepEqual(response.cookies.getAll(), []);
    assert.deepEqual(forwardedCookies(response), jar);
  }
});

test("sign-in page shows the authError message when there is no session", async (t) => {
  fakeSupabase(t);
  assert.match((await homePage({ authError: "session" })).message, /session has expired/);
  assert.match((await homePage({ authError: ["session"] })).message, /session has expired/);
  assert.match((await homePage({ authError: "expired" })).message, /link has expired/);
  assert.match((await homePage({ authError: "invalid" })).message, /could not be verified/);
  assert.deepEqual(await homePage({}), { view: "login", message: undefined });
});

test("sign-in page reports an invalid refresh token and ignores authError once signed in", async (t) => {
  t.mock.method(console, "error", () => {});
  fakeSupabase(t);
  assert.match((await homePage({}, staleCookies())).message, /session has expired/);
  const signedIn = new Map([[authCookie, sessionCookie(session("valid", 3600))]]);
  assert.equal((await homePage({ authError: "session" }, signedIn)).view, "dashboard");
});
