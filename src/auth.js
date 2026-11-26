// Password hashing and signed login tokens, using only Node's crypto module.
//
// Passwords: scrypt with a random salt per user (never store plain passwords).
// Tokens: "<payload>.<signature>", where the signature is an HMAC-SHA256 of the
// payload. This is the same idea as a JWT, kept small so you can read all of it.

const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

async function verifyPassword(password, stored) {
  const [saltHex, keyHex] = stored.split(":");
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function sign(payload, secret) {
  return crypto.createHmac("sha256", secret).update(payload).digest();
}

function signToken(userId, secret, ttlSeconds = 60 * 60 * 24 * 7) {
  const data = { sub: userId, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

// Returns the user id if the token is genuine and not expired, otherwise null.
function verifyToken(token, secret) {
  const [payload, signature] = String(token).split(".");
  if (!payload || !signature) return null;

  const expected = sign(payload, secret);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    return typeof data.sub === "number" && data.exp > now ? data.sub : null;
  } catch {
    return null;
  }
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken };
