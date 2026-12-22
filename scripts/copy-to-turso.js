// One-time copy of the local SQLite data (data/catatuang.sqlite) into the Turso database.
// Usage: TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:copy-to-turso
// It refuses to run if the Turso database already has accounts, so nothing is overwritten.
import { createClient } from "@libsql/client";
import path from "node:path";
import { fileURLToPath } from "node:url";

if (!process.env.TURSO_DATABASE_URL) {
  console.error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN first.");
  process.exit(1);
}

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const localPath = process.env.CATATUANG_DB_PATH || path.join(root, "data", "catatuang.sqlite");

// Opening the local file through database.js first upgrades it to the current schema.
process.env.CATATUANG_DB_PATH = localPath;
const remoteUrl = process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_DATABASE_URL;
const local = await import("../database.js");
await local.ready;

const remote = createClient({ url: remoteUrl, authToken: process.env.TURSO_AUTH_TOKEN });
process.env.TURSO_DATABASE_URL = remoteUrl;

// Create the schema on Turso with the same code the app uses.
const { ready: remoteReady, db: remoteDb } = await import(`../database.js?remote=${Date.now()}`);
await remoteReady;

const existing = Number((await remoteDb.execute("SELECT COUNT(*) AS c FROM users")).rows[0].c);
if (existing > 0) {
  console.error(`Turso already has ${existing} account(s). Nothing was copied.`);
  process.exit(1);
}

const tables = ["users", "families", "categories", "transactions", "transaction_logs"];
const statements = [];
const counts = {};
for (const table of tables) {
  const result = await local.db.execute(`SELECT * FROM ${table}`);
  counts[table] = result.rows.length;
  for (const row of result.rows) {
    const columns = result.columns;
    statements.push({
      sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      args: columns.map((column) => row[column]),
    });
  }
}
await remote.migrate(statements);
console.log("Copied to Turso:", counts);
