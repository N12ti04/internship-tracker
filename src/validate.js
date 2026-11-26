// Input validation. Everything from the client is checked here before it
// reaches the database.

const { HttpError } = require("./http");
const { STATUSES } = require("./db");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCredentials(body, { checkStrength = false } = {}) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!EMAIL_RE.test(email) || email.length > 254) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  if (!password) throw new HttpError(400, "Password is required.");
  if (password.length > 128) throw new HttpError(400, "Password must be 128 characters or fewer.");
  if (checkStrength && password.length < 8) {
    throw new HttpError(400, "Password must be at least 8 characters.");
  }
  return { email, password };
}

const FIELDS = {
  company: { label: "Company", required: true, max: 100 },
  role: { label: "Role", required: true, max: 100 },
  location: { label: "Location", max: 100 },
  url: { label: "Posting link", max: 300, kind: "url" },
  notes: { label: "Notes", max: 2000 },
  applied_on: { label: "Applied on", kind: "date" },
};

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function isHttpUrl(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// partial = true is used for PATCH: only the fields that were sent are checked.
function validateApplication(body, { partial = false } = {}) {
  const out = {};

  for (const [name, rule] of Object.entries(FIELDS)) {
    if (!(name in body)) {
      if (!partial && rule.required) throw new HttpError(400, `${rule.label} is required.`);
      continue;
    }

    let value = body[name];
    if (typeof value === "string") value = value.trim();

    if (value === null || value === "") {
      if (rule.required) throw new HttpError(400, `${rule.label} is required.`);
      out[name] = null;
      continue;
    }
    if (typeof value !== "string") throw new HttpError(400, `${rule.label} must be text.`);
    if (rule.max && value.length > rule.max) {
      throw new HttpError(400, `${rule.label} must be ${rule.max} characters or fewer.`);
    }
    if (rule.kind === "url" && !isHttpUrl(value)) {
      throw new HttpError(400, "Posting link must start with http:// or https://.");
    }
    if (rule.kind === "date" && !isRealDate(value)) {
      throw new HttpError(400, "Applied on must be a real date in YYYY-MM-DD format.");
    }
    out[name] = value;
  }

  if ("status" in body) {
    if (!STATUSES.includes(body.status)) {
      throw new HttpError(400, `Status must be one of: ${STATUSES.join(", ")}.`);
    }
    out.status = body.status;
  } else if (!partial) {
    out.status = "wishlist";
  }

  return out;
}

module.exports = { validateCredentials, validateApplication };
