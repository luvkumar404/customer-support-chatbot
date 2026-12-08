import pg from "pg";

const password = process.env.POSTGRES_RUNTIME_PASSWORD;
if (!/^[a-f0-9]{64}$/.test(password ?? "")) {
  console.error(
    "POSTGRES_RUNTIME_PASSWORD must be 64 lowercase hex characters.",
  );
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(937801)");
  await client.query(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'relay_runtime') THEN
        CREATE ROLE relay_runtime LOGIN;
      END IF;
    END $$;
    GRANT CONNECT ON DATABASE relay TO relay_runtime;
    GRANT USAGE ON SCHEMA public TO relay_runtime;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO relay_runtime;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO relay_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO relay_runtime;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO relay_runtime;
    REVOKE ALL ON TABLE public._prisma_migrations FROM relay_runtime;
  `);
  const { rows } = await client.query(
    "SELECT format('ALTER ROLE relay_runtime PASSWORD %L', $1::text) AS sql",
    [password],
  );
  await client.query(rows[0].sql);
  await client.query("COMMIT");
  console.log("Database runtime role configured.");
} catch {
  console.error("Database runtime role could not be configured.");
  process.exitCode = 1;
} finally {
  await client.end();
}
