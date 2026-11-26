// Fills a local database with a demo account so you can try the app
// (and take screenshots) straight away.
//   npm run seed   then log in as demo@example.com / password123

const path = require("node:path");
const { openDatabase } = require("../src/db");
const { hashPassword } = require("../src/auth");

const DB_FILE = process.env.DB_FILE || path.join(__dirname, "..", "data", "tracker.db");

const EXAMPLES = [
  ["Stripe", "Backend Engineering Intern", "interview", "Remote (US)", "2026-11-12", "Phone screen went well. Technical round next week."],
  ["Spotify", "Data Science Intern", "applied", "Stockholm", "2026-11-18", null],
  ["Shopify", "Frontend Developer Intern", "applied", "Toronto", "2026-11-20", "Applied through a campus referral."],
  ["Notion", "Product Engineering Intern", "wishlist", "San Francisco", null, "Applications open in January."],
  ["Atlassian", "Software Engineer Intern", "offer", "Sydney", "2026-10-30", "Offer deadline is 5 December."],
  ["Dropbox", "Machine Learning Intern", "rejected", "Remote (US)", "2026-10-22", null],
  ["Figma", "Design Engineer Intern", "wishlist", "New York", null, null],
];

async function main() {
  const db = openDatabase(DB_FILE);
  const email = "demo@example.com";

  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
    console.log("Demo account already exists. Log in with demo@example.com / password123");
    return db.close();
  }

  const { lastInsertRowid } = db
    .prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)")
    .run(email, await hashPassword("password123"));

  const insert = db.prepare(
    `INSERT INTO applications (user_id, company, role, status, location, applied_on, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const [company, role, status, location, appliedOn, notes] of EXAMPLES) {
    insert.run(Number(lastInsertRowid), company, role, status, location, appliedOn, notes);
  }

  console.log(`Created ${email} (password: password123) with ${EXAMPLES.length} applications.`);
  db.close();
}

main();
