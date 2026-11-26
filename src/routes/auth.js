const { HttpError } = require("../http");
const { validateCredentials } = require("../validate");
const { hashPassword, verifyPassword, signToken } = require("../auth");

module.exports = function authRoutes({ db, secret }) {
  return [
    {
      method: "POST",
      path: "/api/auth/register",
      async handler({ body }) {
        const { email, password } = validateCredentials(body, { checkStrength: true });
        const hash = await hashPassword(password);

        let id;
        try {
          const result = db
            .prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
            .run(email, hash);
          id = Number(result.lastInsertRowid);
        } catch (err) {
          // The UNIQUE constraint on users.email is the source of truth.
          if (/UNIQUE/i.test(err.message)) {
            throw new HttpError(409, "An account with that email already exists.");
          }
          throw err;
        }
        return { status: 201, body: { token: signToken(id, secret), user: { id, email } } };
      },
    },
    {
      method: "POST",
      path: "/api/auth/login",
      async handler({ body }) {
        const { email, password } = validateCredentials(body);
        const row = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(email);

        // Same message for "no such user" and "wrong password" so the API
        // doesn't reveal which emails have accounts.
        if (!row || !(await verifyPassword(password, row.password_hash))) {
          throw new HttpError(401, "Incorrect email or password.");
        }
        return { body: { token: signToken(row.id, secret), user: { id: row.id, email } } };
      },
    },
    {
      method: "GET",
      path: "/api/auth/me",
      auth: true,
      handler({ user }) {
        return { body: { user } };
      },
    },
  ];
};
