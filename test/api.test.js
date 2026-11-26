const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");

const { openDatabase } = require("../src/db");
const { createApp } = require("../src/app");

let server;
let db;
let base;

before(async () => {
  db = openDatabase(":memory:");
  server = createApp({ db, secret: "test-secret" });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
});

async function api(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function signUp(email) {
  const res = await api("/api/auth/register", {
    method: "POST",
    body: { email, password: "password123" },
  });
  return res.body.token;
}

const sample = { company: "Acme Corp", role: "Software Engineering Intern" };

// ---------- auth ----------

test("register returns a token and rejects duplicate emails", async () => {
  const first = await api("/api/auth/register", {
    method: "POST",
    body: { email: "Dana@Example.com", password: "password123" },
  });
  assert.equal(first.status, 201);
  assert.ok(first.body.token);
  assert.equal(first.body.user.email, "dana@example.com"); // normalised to lowercase

  const again = await api("/api/auth/register", {
    method: "POST",
    body: { email: "dana@example.com", password: "password123" },
  });
  assert.equal(again.status, 409);
});

test("register rejects a bad email and a short password", async () => {
  const badEmail = await api("/api/auth/register", {
    method: "POST",
    body: { email: "not-an-email", password: "password123" },
  });
  assert.equal(badEmail.status, 400);

  const shortPassword = await api("/api/auth/register", {
    method: "POST",
    body: { email: "short@example.com", password: "abc" },
  });
  assert.equal(shortPassword.status, 400);
});

test("login works with the right password and fails with the wrong one", async () => {
  await signUp("login@example.com");

  const ok = await api("/api/auth/login", {
    method: "POST",
    body: { email: "login@example.com", password: "password123" },
  });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);

  const wrong = await api("/api/auth/login", {
    method: "POST",
    body: { email: "login@example.com", password: "wrong-password" },
  });
  assert.equal(wrong.status, 401);

  const unknown = await api("/api/auth/login", {
    method: "POST",
    body: { email: "nobody@example.com", password: "password123" },
  });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, wrong.body.error); // does not reveal which emails exist
});

test("passwords are stored hashed, never in plain text", async () => {
  await signUp("hashed@example.com");
  const row = db.prepare("SELECT password_hash FROM users WHERE email = ?").get("hashed@example.com");
  assert.ok(!row.password_hash.includes("password123"));
  assert.match(row.password_hash, /^[0-9a-f]+:[0-9a-f]+$/);
});

test("protected routes need a valid token", async () => {
  assert.equal((await api("/api/applications")).status, 401);
  assert.equal((await api("/api/applications", { token: "garbage.token" })).status, 401);

  const token = await signUp("me@example.com");
  const me = await api("/api/auth/me", { token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, "me@example.com");
});

test("a token with a tampered payload is rejected", async () => {
  const token = await signUp("tamper@example.com");
  const [payload, signature] = token.split(".");
  const data = JSON.parse(Buffer.from(payload, "base64url").toString());
  data.sub = data.sub + 1; // try to become a different user
  const forged = `${Buffer.from(JSON.stringify(data)).toString("base64url")}.${signature}`;
  assert.equal((await api("/api/auth/me", { token: forged })).status, 401);
});

// ---------- applications ----------

test("create, read, update and delete an application", async () => {
  const token = await signUp("crud@example.com");

  const created = await api("/api/applications", { method: "POST", token, body: sample });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "wishlist"); // default
  const id = created.body.id;

  const fetched = await api(`/api/applications/${id}`, { token });
  assert.equal(fetched.body.company, "Acme Corp");

  const updated = await api(`/api/applications/${id}`, {
    method: "PATCH",
    token,
    body: { status: "applied", applied_on: "2026-11-20", notes: "Referred by Sam." },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.status, "applied");
  assert.equal(updated.body.applied_on, "2026-11-20");
  assert.equal(updated.body.company, "Acme Corp"); // untouched fields stay as they were

  const removed = await api(`/api/applications/${id}`, { method: "DELETE", token });
  assert.equal(removed.status, 204);
  assert.equal((await api(`/api/applications/${id}`, { token })).status, 404);
});

test("validation errors return 400 with a helpful message", async () => {
  const token = await signUp("validate@example.com");
  const post = (body) => api("/api/applications", { method: "POST", token, body });

  assert.match((await post({ role: "Intern" })).body.error, /Company is required/);
  assert.equal((await post({ ...sample, status: "dreaming" })).status, 400);
  assert.equal((await post({ ...sample, url: "javascript:alert(1)" })).status, 400);
  assert.equal((await post({ ...sample, applied_on: "2026-02-31" })).status, 400);
  assert.equal((await post({ ...sample, company: "x".repeat(101) })).status, 400);

  const created = await post(sample);
  const empty = await api(`/api/applications/${created.body.id}`, { method: "PATCH", token, body: {} });
  assert.equal(empty.status, 400);
});

test("list supports a status filter and text search", async () => {
  const token = await signUp("filter@example.com");
  const add = (body) => api("/api/applications", { method: "POST", token, body });
  await add({ company: "Stripe", role: "Backend Intern", status: "interview" });
  await add({ company: "Spotify", role: "Data Intern", status: "applied" });
  await add({ company: "100% Remote Inc", role: "Frontend Intern" });

  const all = await api("/api/applications", { token });
  assert.equal(all.body.length, 3);

  const interviews = await api("/api/applications?status=interview", { token });
  assert.deepEqual(interviews.body.map((a) => a.company), ["Stripe"]);

  const search = await api("/api/applications?q=data", { token });
  assert.deepEqual(search.body.map((a) => a.company), ["Spotify"]);

  const literalPercent = await api("/api/applications?q=100%25", { token });
  assert.equal(literalPercent.body.length, 1); // % is searched literally, not as a wildcard

  assert.equal((await api("/api/applications?status=bogus", { token })).status, 400);
});

test("stats count applications per status", async () => {
  const token = await signUp("stats@example.com");
  const add = (body) => api("/api/applications", { method: "POST", token, body });
  await add({ ...sample, status: "applied" });
  await add({ ...sample, status: "applied" });
  await add({ ...sample, status: "offer" });

  const stats = await api("/api/stats", { token });
  assert.equal(stats.body.total, 3);
  assert.equal(stats.body.counts.applied, 2);
  assert.equal(stats.body.counts.offer, 1);
  assert.equal(stats.body.counts.rejected, 0);
});

test("users cannot see or change each other's applications", async () => {
  const alice = await signUp("alice@example.com");
  const bob = await signUp("bob@example.com");

  const created = await api("/api/applications", { method: "POST", token: alice, body: sample });
  const id = created.body.id;

  assert.equal((await api(`/api/applications/${id}`, { token: bob })).status, 404);
  assert.equal(
    (await api(`/api/applications/${id}`, { method: "PATCH", token: bob, body: { status: "offer" } })).status,
    404
  );
  assert.equal((await api(`/api/applications/${id}`, { method: "DELETE", token: bob })).status, 404);
  assert.equal((await api("/api/applications", { token: bob })).body.length, 0);

  // Alice's row is untouched.
  assert.equal((await api(`/api/applications/${id}`, { token: alice })).body.status, "wishlist");
});

test("unknown routes and methods return JSON errors", async () => {
  assert.equal((await api("/api/nope")).status, 404);
  assert.equal((await api("/api/auth/login")).status, 405);
});

test("the frontend page is served", async () => {
  const res = await fetch(base + "/");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Internship Tracker/);
});
