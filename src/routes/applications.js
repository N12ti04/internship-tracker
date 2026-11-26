const { HttpError } = require("../http");
const { STATUSES } = require("../db");
const { validateApplication } = require("../validate");

const COLUMNS = "id, company, role, status, location, url, notes, applied_on, created_at, updated_at";

function parseId(raw) {
  if (!/^\d+$/.test(raw)) throw new HttpError(404, "Application not found.");
  return Number(raw);
}

// Every query below filters on user_id, so one user can never read or change
// another user's rows. The tests check this.
module.exports = function applicationRoutes({ db }) {
  const findOne = (id, userId) =>
    db.prepare(`SELECT ${COLUMNS} FROM applications WHERE id = ? AND user_id = ?`).get(id, userId);

  return [
    {
      method: "GET",
      path: "/api/applications",
      auth: true,
      handler({ user, query }) {
        const where = ["user_id = ?"];
        const args = [user.id];

        const status = query.get("status");
        if (status) {
          if (!STATUSES.includes(status)) throw new HttpError(400, "Unknown status filter.");
          where.push("status = ?");
          args.push(status);
        }

        const q = (query.get("q") || "").trim();
        if (q) {
          // Escape % and _ so they are searched literally.
          const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
          where.push("(company LIKE ? ESCAPE '\\' OR role LIKE ? ESCAPE '\\')");
          args.push(like, like);
        }

        const rows = db
          .prepare(`SELECT ${COLUMNS} FROM applications WHERE ${where.join(" AND ")} ORDER BY id DESC`)
          .all(...args);
        return { body: rows };
      },
    },
    {
      method: "POST",
      path: "/api/applications",
      auth: true,
      handler({ user, body }) {
        const data = validateApplication(body);
        const result = db
          .prepare(
            `INSERT INTO applications (user_id, company, role, status, location, url, notes, applied_on)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            user.id,
            data.company,
            data.role,
            data.status,
            data.location ?? null,
            data.url ?? null,
            data.notes ?? null,
            data.applied_on ?? null
          );
        return { status: 201, body: findOne(Number(result.lastInsertRowid), user.id) };
      },
    },
    {
      method: "GET",
      path: "/api/applications/:id",
      auth: true,
      handler({ user, params }) {
        const row = findOne(parseId(params.id), user.id);
        if (!row) throw new HttpError(404, "Application not found.");
        return { body: row };
      },
    },
    {
      method: "PATCH",
      path: "/api/applications/:id",
      auth: true,
      handler({ user, params, body }) {
        const id = parseId(params.id);
        const data = validateApplication(body, { partial: true });
        const fields = Object.keys(data); // only whitelisted names from validate.js
        if (fields.length === 0) throw new HttpError(400, "Nothing to update.");

        const sets = fields.map((f) => `${f} = ?`).join(", ");
        const result = db
          .prepare(`UPDATE applications SET ${sets}, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?`)
          .run(...fields.map((f) => data[f]), id, user.id);
        if (result.changes === 0) throw new HttpError(404, "Application not found.");
        return { body: findOne(id, user.id) };
      },
    },
    {
      method: "DELETE",
      path: "/api/applications/:id",
      auth: true,
      handler({ user, params }) {
        const result = db
          .prepare("DELETE FROM applications WHERE id = ? AND user_id = ?")
          .run(parseId(params.id), user.id);
        if (result.changes === 0) throw new HttpError(404, "Application not found.");
        return { status: 204 };
      },
    },
    {
      method: "GET",
      path: "/api/stats",
      auth: true,
      handler({ user }) {
        const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
        const rows = db
          .prepare("SELECT status, COUNT(*) AS n FROM applications WHERE user_id = ? GROUP BY status")
          .all(user.id);
        for (const row of rows) counts[row.status] = row.n;
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        return { body: { total, counts } };
      },
    },
  ];
};
