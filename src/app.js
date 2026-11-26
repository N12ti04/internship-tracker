// Builds the HTTP server: API routes, login check, and static files.

const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const { HttpError, sendJson, readJson } = require("./http");
const { verifyToken } = require("./auth");
const authRoutes = require("./routes/auth");
const applicationRoutes = require("./routes/applications");

const PUBLIC_DIR = path.join(__dirname, "..", "public");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

// Turns "/api/applications/:id" into a regex with a named group per parameter.
function compile(routes) {
  return routes.map((route) => ({
    ...route,
    regex: new RegExp("^" + route.path.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "/?$"),
  }));
}

function createApp({ db, secret }) {
  const routes = compile([...authRoutes({ db, secret }), ...applicationRoutes({ db })]);

  function authenticate(req) {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const userId = verifyToken(token, secret);
    const user = userId && db.prepare("SELECT id, email FROM users WHERE id = ?").get(userId);
    if (!user) throw new HttpError(401, "Please log in.");
    return user;
  }

  async function handleApi(req, res, url) {
    let pathMatched = false;

    for (const route of routes) {
      const match = route.regex.exec(url.pathname);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== req.method) continue;

      const ctx = { params: match.groups ?? {}, query: url.searchParams, body: {}, user: null };
      if (route.auth) ctx.user = authenticate(req);
      if (req.method === "POST" || req.method === "PATCH") ctx.body = await readJson(req);

      const result = (await route.handler(ctx)) ?? {};
      return sendJson(res, result.status ?? 200, result.body);
    }

    throw pathMatched ? new HttpError(405, "Method not allowed.") : new HttpError(404, "Not found.");
  }

  async function serveStatic(res, url) {
    const requested = url.pathname === "/" ? "/index.html" : url.pathname;
    const filePath = path.join(PUBLIC_DIR, path.normalize(requested));

    // Refuse anything that resolves outside /public (path traversal).
    if (!filePath.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, "Not found.");

    try {
      const file = await fs.readFile(filePath);
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
        "Content-Security-Policy":
          "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com",
      });
      res.end(file);
    } catch (err) {
      if (err.code === "ENOENT" || err.code === "EISDIR") throw new HttpError(404, "Not found.");
      throw err;
    }
  }

  return http.createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
      else await serveStatic(res, url);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      sendJson(res, 500, { error: "Something went wrong on the server." });
    }
  });
}

module.exports = { createApp };
