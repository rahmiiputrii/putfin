import { createClient } from "@libsql/client";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.join(directory, "data");
const databasePath = process.env.CATATUANG_DB_PATH || path.join(dataDirectory, "catatuang.sqlite");
const legacyDataPath = path.join(dataDirectory, "family-finances.json");

// Production (Vercel): a Turso database, set by TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.
// Local development: a SQLite file in data/, read by the same libSQL client.
const remoteUrl = process.env.TURSO_DATABASE_URL?.trim();
if (!remoteUrl && process.env.VERCEL) {
  throw new Error("TURSO_DATABASE_URL belum diatur di Environment Variables Vercel.");
}
if (!remoteUrl) mkdirSync(path.dirname(databasePath), { recursive: true });

export const initialData = {
  categories: [
    { id: "kitchen", name: "Belanja dapur", items: [] },
    { id: "dining", name: "Makan di luar", items: [] },
    { id: "bills", name: "Tagihan rumah", items: ["Listrik", "Air", "Internet", "Pulsa"] },
    { id: "housing", name: "Tempat tinggal", items: ["Sewa", "KPR", "Perbaikan"] },
    { id: "transport", name: "Transportasi", items: [] },
    { id: "children", name: "Anak dan pendidikan", items: [] },
    { id: "health", name: "Kesehatan", items: [] },
    { id: "installments", name: "Cicilan dan asuransi", items: [] },
    { id: "personal", name: "Hiburan dan belanja pribadi", items: [] },
    { id: "social", name: "Sosial", items: ["Zakat", "Sedekah", "Hadiah", "Kiriman ke orang tua"] },
    { id: "other", name: "Lain-lain", items: [] },
    { id: "salary", name: "Gaji", items: [], type: "income" },
    { id: "bonus", name: "Bonus atau THR", items: [], type: "income" },
    { id: "side-business", name: "Usaha sampingan", items: [], type: "income" },
    { id: "other-income", name: "Lainnya", items: [], type: "income" },
  ],
  transactions: [],
};

export const isValidDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function isValidStore(value) {
  return value && Array.isArray(value.categories) && value.categories.length > 0 && value.categories.length <= 500 && Array.isArray(value.transactions) && value.transactions.length <= 50000
    && value.categories.every((category) => category && typeof category.id === "string" && category.id.length > 0 && typeof category.name === "string" && category.name.trim().length > 0 && Array.isArray(category.items) && category.items.every((item) => typeof item === "string") && (category.type === undefined || ["expense", "income"].includes(category.type)) && (category.color === undefined || /^#[0-9a-f]{6}$/i.test(category.color)))
    && value.transactions.every((transaction) => transaction && typeof transaction.id === "string" && transaction.id.length > 0 && ["expense", "income"].includes(transaction.type) && Number.isSafeInteger(transaction.amount) && transaction.amount > 0 && typeof transaction.category === "string" && transaction.category.length > 0 && isValidDate(transaction.date) && (transaction.note === undefined || typeof transaction.note === "string"));
}

export const db = createClient(remoteUrl
  ? { url: remoteUrl, authToken: process.env.TURSO_AUTH_TOKEN?.trim() }
  : { url: `file:${databasePath}` });

const all = async (sql, args = []) => (await db.execute({ sql, args })).rows;
const get = async (sql, args = []) => (await all(sql, args))[0];
const txAll = async (tx, sql, args = []) => (await tx.execute({ sql, args })).rows;
const txGet = async (tx, sql, args = []) => (await txAll(tx, sql, args))[0];

async function inWriteTransaction(work) {
  const tx = await db.transaction("write");
  try {
    const result = await work(tx);
    await tx.commit();
    return result;
  } finally {
    tx.close();
  }
}

export function isUniqueViolation(error) {
  return /UNIQUE constraint failed/i.test(String(error?.message ?? "")) || error?.code === "SQLITE_CONSTRAINT_UNIQUE";
}

export const usernamePattern = /^[a-z0-9._-]{3,32}$/;

// Timestamps are always stored in UTC (ISO 8601), whatever the server's time zone is.
// The app converts them to Asia/Jakarta (WIB) for display.
const nowUtc = () => new Date().toISOString();
const trackedFields = ["type", "amount", "category", "date", "note"];
const pickTracked = (transaction) => Object.fromEntries(trackedFields.map((field) => [field, field === "note" ? transaction.note ?? "" : transaction[field]]));

function makeInviteCode() {
  return randomBytes(8).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
}

const usersTableSql = (name) => `CREATE TABLE IF NOT EXISTS ${name} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    family_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`;

async function columnNames(table) {
  return (await all(`PRAGMA table_info(${table})`)).map((row) => row.name);
}

async function setUpSchema() {
  if (!remoteUrl) {
    await db.execute("PRAGMA journal_mode = WAL");
    await db.execute("PRAGMA busy_timeout = 5000");
  }
  await db.executeMultiple(`
    ${usersTableSql("users")};
    CREATE TABLE IF NOT EXISTS families (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      owner_user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS categories (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      position INTEGER NOT NULL,
      name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'expense',
      color TEXT,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE IF NOT EXISTS transactions (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      position INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      category TEXT NOT NULL,
      date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT,
      created_by INTEGER,
      updated_at TEXT,
      updated_by INTEGER,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS transaction_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      transaction_id TEXT NOT NULL,
      action TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      at TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT
    );
    CREATE INDEX IF NOT EXISTS transaction_logs_lookup_idx ON transaction_logs(owner_user_id, transaction_id);
  `);

  // Upgrades for databases made by older versions of CatatUang.
  let userColumns = await columnNames("users");
  if (!userColumns.includes("family_id")) {
    await db.execute("ALTER TABLE users ADD COLUMN family_id TEXT");
    userColumns = await columnNames("users");
  }
  if (!userColumns.includes("username")) await migrateUsersToUsername();

  const transactionColumns = await columnNames("transactions");
  for (const [name, definition] of [["created_at", "TEXT"], ["created_by", "INTEGER"], ["updated_at", "TEXT"], ["updated_by", "INTEGER"]]) {
    if (!transactionColumns.includes(name)) await db.execute(`ALTER TABLE transactions ADD COLUMN ${name} ${definition}`);
  }

  for (const user of await all("SELECT id FROM users WHERE family_id IS NULL")) {
    const familyId = randomUUID();
    await db.batch([
      { sql: "INSERT INTO families (id, name, invite_code, owner_user_id) VALUES (?, ?, ?, ?)", args: [familyId, "Keluarga CatatUang", makeInviteCode(), user.id] },
      { sql: "UPDATE users SET family_id = ? WHERE id = ?", args: [familyId, user.id] },
    ], "write");
  }
}

// Older databases identified users by email (NOT NULL). Rebuild the table so login uses a
// username; existing users get the part of their email before "@" (made unique if needed).
async function migrateUsersToUsername() {
  const users = await all("SELECT id, email, password_salt, password_hash, family_id, created_at FROM users ORDER BY id");
  const taken = new Set();
  const inserts = users.map((user) => {
    let base = String(user.email ?? "").split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 28);
    if (base.length < 3) base = `user${user.id}`;
    let username = base;
    for (let suffix = 2; taken.has(username); suffix += 1) username = `${base}${suffix}`;
    taken.add(username);
    return { sql: "INSERT INTO users_new (id, username, email, password_salt, password_hash, family_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", args: [user.id, username, user.email, user.password_salt, user.password_hash, user.family_id, user.created_at] };
  });
  // migrate() runs the batch in one transaction with foreign keys switched off.
  await db.migrate([usersTableSql("users_new"), ...inserts, "DROP TABLE users", "ALTER TABLE users_new RENAME TO users"]);
}

export const ready = setUpSchema();
ready.catch((error) => console.error("Database CatatUang tidak dapat disiapkan:", error));

function writeStoreStatements(userId, store) {
  return [
    { sql: "DELETE FROM categories WHERE user_id = ?", args: [userId] },
    { sql: "DELETE FROM transactions WHERE user_id = ?", args: [userId] },
    ...store.categories.map((category, position) => ({
      sql: "INSERT INTO categories (user_id, id, position, name, items_json, type, color) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [userId, category.id, position, category.name, JSON.stringify(category.items), category.type ?? "expense", category.color ?? null],
    })),
    ...store.transactions.map((transaction, position) => ({
      sql: "INSERT INTO transactions (user_id, id, position, type, amount, category, date, note, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [userId, transaction.id, position, transaction.type, transaction.amount, transaction.category, transaction.date, transaction.note ?? "", transaction.meta?.createdAt ?? null, transaction.meta?.createdBy ?? null, transaction.meta?.updatedAt ?? null, transaction.meta?.updatedBy ?? null],
    })),
  ];
}

// Compares the incoming store with what is saved and stamps who created or changed each
// transaction. Client-sent metadata is ignored: the server is the only source of it.
// Returns the stamped transactions and the log statements to write with them.
function stampAndLogTransactions(existingRows, ownerId, actorId, incoming) {
  const existing = new Map(existingRows.map((row) => [row.id, row]));
  const logs = [];
  const log = (transactionId, action, before, after) => logs.push({
    sql: "INSERT INTO transaction_logs (owner_user_id, transaction_id, action, user_id, at, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [ownerId, transactionId, action, actorId, at, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null],
  });
  const at = nowUtc();
  const seen = new Set();
  const transactions = incoming.map((transaction) => {
    seen.add(transaction.id);
    const after = pickTracked(transaction);
    const previous = existing.get(transaction.id);
    if (!previous) {
      log(transaction.id, "create", null, after);
      return { ...transaction, meta: { createdAt: at, createdBy: actorId, updatedAt: null, updatedBy: null } };
    }
    const before = pickTracked(previous);
    const meta = { createdAt: previous.created_at, createdBy: previous.created_by, updatedAt: previous.updated_at, updatedBy: previous.updated_by };
    if (JSON.stringify(before) === JSON.stringify(after)) return { ...transaction, meta };
    log(transaction.id, "update", before, after);
    return { ...transaction, meta: { ...meta, updatedAt: at, updatedBy: actorId } };
  });
  for (const row of existingRows) {
    if (!seen.has(row.id)) log(row.id, "delete", pickTracked(row), null);
  }
  return { transactions, logs };
}

export function loadLegacyStore() {
  try {
    const legacy = JSON.parse(readFileSync(legacyDataPath, "utf8"));
    if (isValidStore(legacy)) {
      if (!legacy.categories.some((category) => category.type === "income")) {
        legacy.categories.push(...initialData.categories.filter((category) => category.type === "income"));
      }
      return legacy;
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Data JSON lama tidak dapat dimigrasikan:", error.message);
  }
  return structuredClone(initialData);
}

export async function userCount() {
  return Number((await get("SELECT COUNT(*) AS count FROM users")).count);
}

// Accepts the username, or the old email for accounts created before usernames existed.
export async function findUserByLogin(login) {
  return get("SELECT id, username, password_salt, password_hash FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?)", [login, login]);
}

export async function createFamilyAccount({ username, passwordSalt, passwordHash, familyCode, familyName, initialStore }) {
  return inWriteTransaction(async (tx) => {
    const normalizedCode = familyCode?.replace(/[\s-]/g, "").toUpperCase();
    const family = normalizedCode
      ? await txGet(tx, "SELECT id, name, invite_code, owner_user_id FROM families WHERE replace(invite_code, '-', '') = ?", [normalizedCode])
      : null;
    if (normalizedCode && !family) return { error: "family_not_found" };

    const result = await tx.execute({ sql: "INSERT INTO users (username, password_salt, password_hash, family_id) VALUES (?, ?, ?, ?)", args: [username, passwordSalt, passwordHash, family?.id ?? null] });
    const userId = Number(result.lastInsertRowid);
    if (family) {
      return { user: { id: userId, username }, family: { id: family.id, name: family.name, inviteCode: family.invite_code, ownerUserId: family.owner_user_id } };
    }

    const familyId = randomUUID();
    const inviteCode = makeInviteCode();
    const name = familyName?.trim() || "Keluarga CatatUang";
    const startingStore = initialStore ?? structuredClone(initialData);
    const { transactions, logs } = stampAndLogTransactions([], userId, userId, startingStore.transactions);
    await tx.batch([
      { sql: "INSERT INTO families (id, name, invite_code, owner_user_id) VALUES (?, ?, ?, ?)", args: [familyId, name, inviteCode, userId] },
      { sql: "UPDATE users SET family_id = ? WHERE id = ?", args: [familyId, userId] },
      ...writeStoreStatements(userId, { ...startingStore, transactions }),
      ...logs,
    ]);
    return { user: { id: userId, username }, family: { id: familyId, name, inviteCode, ownerUserId: userId } };
  });
}

async function getFamilyByUserId(userId) {
  return get("SELECT families.id, families.name, families.invite_code, families.owner_user_id FROM families JOIN users ON users.family_id = families.id WHERE users.id = ?", [userId]);
}

export async function getFamilyInfo(userId) {
  const family = await getFamilyByUserId(userId);
  if (!family) return null;
  const memberCount = Number((await get("SELECT COUNT(*) AS count FROM users WHERE family_id = ?", [family.id])).count);
  return { id: family.id, name: family.name, inviteCode: family.invite_code, memberCount };
}

export async function loadStore(userId) {
  const family = await getFamilyByUserId(userId);
  if (!family) return { categories: [], transactions: [] };
  const dataOwnerId = family.owner_user_id;
  const [categoryRows, transactionRows] = await Promise.all([
    all("SELECT id, name, items_json, type, color FROM categories WHERE user_id = ? ORDER BY position", [dataOwnerId]),
    all(`
      SELECT t.id, t.type, t.amount, t.category, t.date, t.note, t.created_at, t.updated_at, creator.username AS created_by_name, editor.username AS updated_by_name
      FROM transactions t
      LEFT JOIN users creator ON creator.id = t.created_by
      LEFT JOIN users editor ON editor.id = t.updated_by
      WHERE t.user_id = ? ORDER BY t.position
    `, [dataOwnerId]),
  ]);
  const categories = categoryRows.map((row) => ({
    id: row.id,
    name: row.name,
    items: JSON.parse(row.items_json),
    type: row.type,
    ...(row.color ? { color: row.color } : {}),
  }));
  const transactions = transactionRows.map((row) => ({
    id: row.id,
    type: row.type,
    amount: Number(row.amount),
    category: row.category,
    date: row.date,
    note: row.note,
    createdAt: row.created_at,
    createdBy: row.created_by_name,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by_name,
  }));
  return { categories, transactions };
}

export async function saveStore(userId, store) {
  const family = await getFamilyByUserId(userId);
  if (!family) throw new Error("Akun tidak terhubung ke grup keluarga.");
  const ownerId = family.owner_user_id;
  await inWriteTransaction(async (tx) => {
    const existingRows = await txAll(tx, "SELECT id, type, amount, category, date, note, created_at, created_by, updated_at, updated_by FROM transactions WHERE user_id = ?", [ownerId]);
    const { transactions, logs } = stampAndLogTransactions(existingRows.map((row) => ({ ...row, amount: Number(row.amount) })), ownerId, userId, store.transactions);
    await tx.batch([...writeStoreStatements(ownerId, { ...store, transactions }), ...logs]);
  });
}

export async function loadTransactionLogs(userId, transactionId) {
  const family = await getFamilyByUserId(userId);
  if (!family) return [];
  const rows = await all(`
    SELECT l.id, l.action, l.at, l.before_json, l.after_json, u.username
    FROM transaction_logs l LEFT JOIN users u ON u.id = l.user_id
    WHERE l.owner_user_id = ? AND l.transaction_id = ?
    ORDER BY l.id DESC LIMIT 200
  `, [family.owner_user_id, transactionId]);
  return rows.map((row) => ({
    id: Number(row.id),
    action: row.action,
    at: row.at,
    by: row.username,
    before: row.before_json ? JSON.parse(row.before_json) : null,
    after: row.after_json ? JSON.parse(row.after_json) : null,
  }));
}

export async function createSession(tokenHash, userId, expiresAt) {
  await db.execute({ sql: "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", args: [tokenHash, userId, expiresAt] });
}

export async function findSession(tokenHash, now) {
  return get("SELECT users.id, users.username, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?", [tokenHash, now]);
}

export async function deleteSession(tokenHash) {
  await db.execute({ sql: "DELETE FROM sessions WHERE token_hash = ?", args: [tokenHash] });
}

export async function deleteExpiredSessions(now) {
  await db.execute({ sql: "DELETE FROM sessions WHERE expires_at <= ?", args: [now] });
}
