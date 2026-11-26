// Entry point: node src/server.js

const path = require("node:path");
const { openDatabase } = require("./db");
const { createApp } = require("./app");

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, "..", "data", "tracker.db");

let secret = process.env.JWT_SECRET;
if (!secret) {
  if (process.env.NODE_ENV === "production") {
    console.error("JWT_SECRET must be set in production.");
    process.exit(1);
  }
  secret = "dev-only-secret-change-me";
  console.warn("JWT_SECRET is not set. Using an insecure development secret.");
}

const db = openDatabase(DB_FILE);
const server = createApp({ db, secret });

server.listen(PORT, () => {
  console.log(`Internship Tracker running at http://localhost:${PORT}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
