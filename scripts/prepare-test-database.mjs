import "dotenv/config";
import pg from "pg";
import { spawnSync } from "node:child_process";
import { testDatabaseUrl } from "../tests/helpers/test-database.mjs";

const databaseUrl = testDatabaseUrl();
const url = new URL(databaseUrl);
const name = decodeURIComponent(url.pathname.slice(1));
if (!/^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(name))
  throw new Error("Use a simple database name for TEST_DATABASE_URL.");
// Only local development servers are provisioned automatically; remote test DBs must already exist.
if (["localhost", "127.0.0.1"].includes(url.hostname)) {
  const admin = new URL(databaseUrl);
  admin.pathname = "/postgres";
  const pool = new pg.Pool({
    connectionString: admin.toString(),
    connectionTimeoutMillis: 5000,
  });
  try {
    if (
      !(
        await pool.query("SELECT 1 FROM pg_database WHERE datname = $1", [name])
      ).rowCount
    )
      await pool.query(`CREATE DATABASE "${name}"`);
  } finally {
    await pool.end();
  }
}
const result = spawnSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
    windowsHide: true,
  },
);
process.exitCode = result.status ?? 1;
