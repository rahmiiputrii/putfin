import Database from "better-sqlite3";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));
const dataDirectory = path.join(directory, "data");
const databasePath = process.env.CATATUANG_DB_PATH || path.join(dataDirectory, "catatuang.sqlite");
const legacyDataPath = path.join(dataDirectory, "family-finances.json");

mkdirSync(path.dirname(databasePath), { recursive: true });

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

export const db = new Database(databasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    family_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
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

const userColumns = db.pragma("table_info(users)");
if (!userColumns.some((column) => column.name === "family_id")) {
  db.exec("ALTER TABLE users ADD COLUMN family_id TEXT");
}

export const usernamePattern = /^[a-z0-9._-]{3,32}$/;

// Older databases identified users by email (NOT NULL). Rebuild the table so login uses a
// username; existing users get the part of their email before "@" (made unique if needed).
if (!db.pragma("table_info(users)").some((column) => column.name === "username")) {
  db.pragma("foreign_keys = OFF");
  db.transaction(() => {
    db.exec(`CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE,
      email TEXT,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      family_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const taken = new Set();
    const insert = db.prepare("INSERT INTO users_new (id, username, email, password_salt, password_hash, family_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const user of db.prepare("SELECT id, email, password_salt, password_hash, family_id, created_at FROM users ORDER BY id").all()) {
      let base = String(user.email ?? "").split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 28);
      if (base.length < 3) base = `user${user.id}`;
      let username = base;
      for (let suffix = 2; taken.has(username); suffix += 1) username = `${base}${suffix}`;
      taken.add(username);
      insert.run(user.id, username, user.email, user.password_salt, user.password_hash, user.family_id, user.created_at);
    }
    db.exec("DROP TABLE users; ALTER TABLE users_new RENAME TO users;");
    if (db.pragma("foreign_key_check").length) throw new Error("Migrasi username gagal: referensi pengguna rusak.");
  })();
  db.pragma("foreign_keys = ON");
}

const transactionColumns = db.pragma("table_info(transactions)").map((column) => column.name);
for (const [name, definition] of [["created_at", "TEXT"], ["created_by", "INTEGER"], ["updated_at", "TEXT"], ["updated_by", "INTEGER"]]) {
  if (!transactionColumns.includes(name)) db.exec(`ALTER TABLE transactions ADD COLUMN ${name} ${definition}`);
}

// Timestamps are always stored in UTC (ISO 8601), whatever the server's time zone is.
// The app converts them to Asia/Jakarta (WIB) for display.
const nowUtc = () => new Date().toISOString();
const trackedFields = ["type", "amount", "category", "date", "note"];
const pickTracked = (transaction) => Object.fromEntries(trackedFields.map((field) => [field, field === "note" ? transaction.note ?? "" : transaction[field]]));

function makeInviteCode() {
  return randomBytes(8).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
}

const assignExistingUsersToFamilies = db.transaction(() => {
  const unassignedUsers = db.prepare("SELECT id FROM users WHERE family_id IS NULL").all();
  const insertFamily = db.prepare("INSERT INTO families (id, name, invite_code, owner_user_id) VALUES (?, ?, ?, ?)");
  const assignFamily = db.prepare("UPDATE users SET family_id = ? WHERE id = ?");
  for (const user of unassignedUsers) {
    const familyId = randomUUID();
    insertFamily.run(familyId, "Keluarga CatatUang", makeInviteCode(), user.id);
    assignFamily.run(familyId, user.id);
  }
});
assignExistingUsersToFamilies();

function writeStoreRows(userId, store) {
  db.prepare("DELETE FROM categories WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM transactions WHERE user_id = ?").run(userId);
  const insertCategory = db.prepare("INSERT INTO categories (user_id, id, position, name, items_json, type, color) VALUES (?, ?, ?, ?, ?, ?, ?)");
  store.categories.forEach((category, position) => insertCategory.run(userId, category.id, position, category.name, JSON.stringify(category.items), category.type ?? "expense", category.color ?? null));
  const insertTransaction = db.prepare("INSERT INTO transactions (user_id, id, position, type, amount, category, date, note, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  store.transactions.forEach((transaction, position) => insertTransaction.run(userId, transaction.id, position, transaction.type, transaction.amount, transaction.category, transaction.date, transaction.note ?? "", transaction.meta?.createdAt ?? null, transaction.meta?.createdBy ?? null, transaction.meta?.updatedAt ?? null, transaction.meta?.updatedBy ?? null));
}

// Compares the incoming store with what is saved and stamps who created or changed each
// transaction. Client-sent metadata is ignored: the server is the only source of it.
function stampAndLogTransactions(ownerId, actorId, incoming) {
  const existingRows = db.prepare("SELECT id, type, amount, category, date, note, created_at, created_by, updated_at, updated_by FROM transactions WHERE user_id = ?").all(ownerId);
  const existing = new Map(existingRows.map((row) => [row.id, row]));
  const insertLog = db.prepare("INSERT INTO transaction_logs (owner_user_id, transaction_id, action, user_id, at, before_json, after_json) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const at = nowUtc();
  const seen = new Set();
  const transactions = incoming.map((transaction) => {
    seen.add(transaction.id);
    const after = pickTracked(transaction);
    const previous = existing.get(transaction.id);
    if (!previous) {
      insertLog.run(ownerId, transaction.id, "create", actorId, at, null, JSON.stringify(after));
      return { ...transaction, meta: { createdAt: at, createdBy: actorId, updatedAt: null, updatedBy: null } };
    }
    const before = pickTracked(previous);
    const meta = { createdAt: previous.created_at, createdBy: previous.created_by, updatedAt: previous.updated_at, updatedBy: previous.updated_by };
    if (JSON.stringify(before) === JSON.stringify(after)) return { ...transaction, meta };
    insertLog.run(ownerId, transaction.id, "update", actorId, at, JSON.stringify(before), JSON.stringify(after));
    return { ...transaction, meta: { ...meta, updatedAt: at, updatedBy: actorId } };
  });
  for (const row of existingRows) {
    if (!seen.has(row.id)) insertLog.run(ownerId, row.id, "delete", actorId, at, JSON.stringify(pickTracked(row)), null);
  }
  return transactions;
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

export function userCount() {
  return db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
}

// Accepts the username, or the old email for accounts created before usernames existed.
export function findUserByLogin(login) {
  return db.prepare("SELECT id, username, password_salt, password_hash FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?)").get(login, login);
}

export function createFamilyAccount({ username, passwordSalt, passwordHash, familyCode, familyName, initialStore }) {
  return db.transaction(() => {
    const normalizedCode = familyCode?.replace(/[\s-]/g, "").toUpperCase();
    const family = normalizedCode
      ? db.prepare("SELECT id, name, invite_code, owner_user_id FROM families WHERE replace(invite_code, '-', '') = ?").get(normalizedCode)
      : null;
    if (normalizedCode && !family) return { error: "family_not_found" };

    const result = db.prepare("INSERT INTO users (username, password_salt, password_hash, family_id) VALUES (?, ?, ?, ?)").run(username, passwordSalt, passwordHash, family?.id ?? null);
    const userId = Number(result.lastInsertRowid);
    if (family) {
      return { user: { id: userId, username }, family: { id: family.id, name: family.name, inviteCode: family.invite_code, ownerUserId: family.owner_user_id } };
    }

    const familyId = randomUUID();
    const inviteCode = makeInviteCode();
    const name = familyName?.trim() || "Keluarga CatatUang";
    db.prepare("INSERT INTO families (id, name, invite_code, owner_user_id) VALUES (?, ?, ?, ?)").run(familyId, name, inviteCode, userId);
    db.prepare("UPDATE users SET family_id = ? WHERE id = ?").run(familyId, userId);
    const startingStore = initialStore ?? structuredClone(initialData);
    writeStoreRows(userId, { ...startingStore, transactions: stampAndLogTransactions(userId, userId, startingStore.transactions) });
    return { user: { id: userId, username }, family: { id: familyId, name, inviteCode, ownerUserId: userId } };
  })();
}

function getFamilyByUserId(userId) {
  return db.prepare("SELECT families.id, families.name, families.invite_code, families.owner_user_id FROM families JOIN users ON users.family_id = families.id WHERE users.id = ?").get(userId);
}

export function getFamilyInfo(userId) {
  const family = getFamilyByUserId(userId);
  if (!family) return null;
  const memberCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE family_id = ?").get(family.id).count;
  return { id: family.id, name: family.name, inviteCode: family.invite_code, memberCount };
}

export function loadStore(userId) {
  const family = getFamilyByUserId(userId);
  if (!family) return { categories: [], transactions: [] };
  const dataOwnerId = family.owner_user_id;
  const categories = db.prepare("SELECT id, name, items_json, type, color FROM categories WHERE user_id = ? ORDER BY position").all(dataOwnerId).map((row) => ({
    id: row.id,
    name: row.name,
    items: JSON.parse(row.items_json),
    type: row.type,
    ...(row.color ? { color: row.color } : {}),
  }));
  const transactions = db.prepare(`
    SELECT t.id, t.type, t.amount, t.category, t.date, t.note, t.created_at, t.updated_at, creator.username AS created_by_name, editor.username AS updated_by_name
    FROM transactions t
    LEFT JOIN users creator ON creator.id = t.created_by
    LEFT JOIN users editor ON editor.id = t.updated_by
    WHERE t.user_id = ? ORDER BY t.position
  `).all(dataOwnerId).map((row) => ({
    id: row.id,
    type: row.type,
    amount: row.amount,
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

export function saveStore(userId, store) {
  const family = getFamilyByUserId(userId);
  if (!family) throw new Error("Akun tidak terhubung ke grup keluarga.");
  db.transaction(() => {
    const transactions = stampAndLogTransactions(family.owner_user_id, userId, store.transactions);
    writeStoreRows(family.owner_user_id, { ...store, transactions });
  })();
}

export function loadTransactionLogs(userId, transactionId) {
  const family = getFamilyByUserId(userId);
  if (!family) return [];
  return db.prepare(`
    SELECT l.id, l.action, l.at, l.before_json, l.after_json, u.username
    FROM transaction_logs l LEFT JOIN users u ON u.id = l.user_id
    WHERE l.owner_user_id = ? AND l.transaction_id = ?
    ORDER BY l.id DESC LIMIT 200
  `).all(family.owner_user_id, transactionId).map((row) => ({
    id: row.id,
    action: row.action,
    at: row.at,
    by: row.username,
    before: row.before_json ? JSON.parse(row.before_json) : null,
    after: row.after_json ? JSON.parse(row.after_json) : null,
  }));
}

export function createSession(tokenHash, userId, expiresAt) {
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(tokenHash, userId, expiresAt);
}

export function findSession(tokenHash, now) {
  return db.prepare("SELECT users.id, users.username, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?").get(tokenHash, now);
}

export function deleteSession(tokenHash) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function deleteExpiredSessions(now) {
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
}