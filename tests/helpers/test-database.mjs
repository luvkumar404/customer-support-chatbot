export function testDatabaseUrl() {
  const original =
    process.env.RELAY_TEST_BASE_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!original)
    throw new Error("DATABASE_URL is required for database tests.");
  process.env.RELAY_TEST_BASE_DATABASE_URL = original;
  const base = new URL(original);
  const target = process.env.TEST_DATABASE_URL
    ? new URL(process.env.TEST_DATABASE_URL)
    : new URL(original);
  if (!process.env.TEST_DATABASE_URL) {
    if (!["localhost", "127.0.0.1"].includes(base.hostname))
      throw new Error(
        "Set TEST_DATABASE_URL to an isolated database before running tests against a remote database server.",
      );
    target.pathname = `${base.pathname}_test`;
  }
  const identity = (url) =>
    `${["localhost", "127.0.0.1"].includes(url.hostname) ? "loopback" : url.hostname.toLowerCase()}:${url.port || "5432"}${decodeURIComponent(url.pathname)}`;
  if (identity(target) === identity(base))
    throw new Error("Tests must not use the application database.");
  return target.toString();
}
