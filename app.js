import express from "express";
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  createFamilyAccount,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  findSession,
  getFamilyInfo,
  findUserByLogin,
  isValidStore,
  initialData,
  loadLegacyStore,
  loadStore,
  isUniqueViolation,
  loadTransactionLogs,
  ready,
  saveStore,
  userCount,
  usernamePattern,
} from "./database.js";

const app = express();
const scrypt = promisify(scryptCallback);
const sessionCookie = "catatuang_session";
const sessionDurationMs = 7 * 24 * 60 * 60 * 1000;
const maxPasswordLength = 128;
const loginAttempts = new Map();

app.use(express.json({ limit: "10mb" }));
// Make sure tables exist (and old databases are upgraded) before handling any request.
app.use(async (_request, _response, next) => {
  await ready;
  next();
});

function normalizeLogin(value) {
  return typeof value === "string" ? value.trim().toLowerCase().slice(0, 254) : "";
}

function readSessionToken(request) {
  const cookies = request.headers.cookie?.split(";") ?? [];
  const cookie = cookies.map((part) => part.trim()).find((part) => part.startsWith(`${sessionCookie}=`));
  return cookie?.slice(sessionCookie.length + 1) || "";
}

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function setSessionCookie(response, token) {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${sessionCookie}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDurationMs / 1000}${secure}`);
}

function clearSessionCookie(response) {
  const secure = process.env.NODE_ENV === "production" || process.env.VERCEL ? "; Secure" : "";
  response.setHeader("Set-Cookie", `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
}

async function issueSession(userId, response) {
  const token = randomBytes(32).toString("base64url");
  await createSession(hashToken(token), userId, Date.now() + sessionDurationMs);
  setSessionCookie(response, token);
}

async function getRequestUser(request) {
  const token = readSessionToken(request);
  if (!token) return null;
  await deleteExpiredSessions(Date.now());
  return (await findSession(hashToken(token), Date.now())) ?? null;
}

async function requireAuth(request, response, next) {
  const user = await getRequestUser(request);
  if (!user) {
    response.status(401).json({ error: "Sesi berakhir. Silakan masuk kembali." });
    return;
  }
  request.user = user;
  next();
}

function recordFailedLogin(key) {
  const now = Date.now();
  const attempt = loginAttempts.get(key);
  if (!attempt || now - attempt.startedAt > 15 * 60 * 1000) {
    loginAttempts.set(key, { count: 1, startedAt: now });
    return;
  }
  attempt.count += 1;
}

function isLoginRateLimited(key) {
  const attempt = loginAttempts.get(key);
  return Boolean(attempt && attempt.count >= 8 && Date.now() - attempt.startedAt <= 15 * 60 * 1000);
}

app.get("/api/auth/status", async (_request, response) => {
  response.set("Cache-Control", "no-store").json({ hasUsers: (await userCount()) > 0 });
});

app.get("/api/auth/me", async (request, response) => {
  const user = await getRequestUser(request);
  if (!user) {
    response.set("Cache-Control", "no-store").json({ user: null });
    return;
  }
  response.set("Cache-Control", "no-store").json({ user: { id: user.id, username: user.username } });
});

app.get("/api/family", requireAuth, async (request, response) => {
  const family = await getFamilyInfo(request.user.id);
  if (!family) {
    response.status(404).json({ error: "Grup keluarga tidak ditemukan." });
    return;
  }
  response.set("Cache-Control", "no-store").json({ family });
});

app.post("/api/auth/register", async (request, response) => {
  const username = normalizeLogin(request.body?.username);
  const password = request.body?.password;
  const familyCode = typeof request.body?.familyCode === "string" ? request.body.familyCode.trim() : "";
  const familyName = typeof request.body?.familyName === "string" ? request.body.familyName.trim() : "";
  const passwordLength = typeof password === "string" ? Array.from(password).length : 0;
  if (!usernamePattern.test(username) || passwordLength < 10 || passwordLength > maxPasswordLength || familyCode.length > 32 || familyName.length > 80) {
    response.status(400).json({ error: "Periksa username (3–32 huruf kecil, angka, titik, garis bawah, atau strip), kata sandi (10–128 karakter), nama keluarga, dan kode undangan." });
    return;
  }
  const passwordSalt = randomBytes(16).toString("hex");
  const passwordHash = (await scrypt(password, passwordSalt, 64)).toString("hex");
  try {
    const initialStore = familyCode ? undefined : (await userCount()) === 0 ? loadLegacyStore() : structuredClone(initialData);
    const account = await createFamilyAccount({ username, passwordSalt, passwordHash, familyCode, familyName, initialStore });
    if (account.error === "family_not_found") {
      response.status(404).json({ error: "Kode undangan keluarga tidak ditemukan." });
      return;
    }
    await issueSession(account.user.id, response);
    response.status(201).json({ user: account.user, family: account.family });
  } catch (error) {
    if (isUniqueViolation(error)) {
      response.status(409).json({ error: "Username tersebut sudah dipakai." });
      return;
    }
    response.status(500).json({ error: "Akun tidak dapat dibuat." });
  }
});

app.post("/api/auth/login", async (request, response) => {
  const login = normalizeLogin(request.body?.username);
  const password = request.body?.password;
  const key = `${request.ip}:${login}`;
  if (isLoginRateLimited(key)) {
    response.status(429).json({ error: "Terlalu banyak percobaan. Coba lagi dalam 15 menit." });
    return;
  }
  const user = login ? await findUserByLogin(login) : null;
  const validPasswordInput = typeof password === "string" && Array.from(password).length <= maxPasswordLength;
  const passwordHash = user && validPasswordInput ? await scrypt(password, user.password_salt, 64) : randomBytes(64);
  const storedHash = user ? Buffer.from(user.password_hash, "hex") : Buffer.alloc(64);
  const matches = Boolean(user && storedHash.length === passwordHash.length && timingSafeEqual(storedHash, passwordHash));
  if (!matches) {
    recordFailedLogin(key);
    response.status(401).json({ error: "Username atau kata sandi salah." });
    return;
  }
  loginAttempts.delete(key);
  await issueSession(user.id, response);
  response.set("Cache-Control", "no-store").json({ user: { id: user.id, username: user.username } });
});

app.post("/api/auth/logout", async (request, response) => {
  const token = readSessionToken(request);
  if (token) await deleteSession(hashToken(token));
  clearSessionCookie(response);
  response.status(200).json({ loggedOut: true });
});

app.get("/api/data", requireAuth, async (request, response) => {
  try {
    response.set("Cache-Control", "no-store").json(await loadStore(request.user.id));
  } catch {
    response.status(500).json({ error: "Data keluarga tidak dapat dibaca." });
  }
});

app.put("/api/data", requireAuth, async (request, response) => {
  const { categories, transactions } = request.body ?? {};
  if (!isValidStore({ categories, transactions })) {
    response.status(400).json({ error: "Format data tidak valid." });
    return;
  }
  try {
    await saveStore(request.user.id, { categories, transactions });
    response.set("Cache-Control", "no-store").json({ saved: true, ...(await loadStore(request.user.id)) });
  } catch {
    response.status(500).json({ error: "Data keluarga tidak dapat disimpan." });
  }
});

app.get("/api/transactions/:id/logs", requireAuth, async (request, response) => {
  try {
    response.set("Cache-Control", "no-store").json({ logs: await loadTransactionLogs(request.user.id, request.params.id) });
  } catch {
    response.status(500).json({ error: "Log transaksi tidak dapat dibaca." });
  }
});

app.use((error, _request, response, _next) => {
  console.error("CatatUang API error:", error);
  response.status(500).json({ error: "Server CatatUang sedang bermasalah. Coba lagi sebentar lagi." });
});

export default app;
