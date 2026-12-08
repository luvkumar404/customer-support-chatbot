import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const project = `relay-gate-${randomBytes(6).toString("hex")}`;
const tls = mkdtempSync(resolve(".relay-gate-"));
const secret = () => randomBytes(32).toString("hex");
const env = {
  ...process.env,
  APP_HOST: "nginx",
  APP_IMAGE: process.env.APP_IMAGE ?? "relay-app:local",
  OPS_IMAGE: process.env.OPS_IMAGE ?? "relay-ops:local",
  VERIFY_IMAGE: process.env.VERIFY_IMAGE ?? "relay-verify:local",
  VERIFY_TLS_DIR: tls,
  POSTGRES_PASSWORD: secret(),
  POSTGRES_RUNTIME_PASSWORD: secret(),
  REDIS_PASSWORD: secret(),
  AUTH_SECRET: secret(),
  S3_BUCKET: "relay-verification",
  S3_REGION: "us-east-1",
  OPENAI_API_KEY: "",
  GOOGLE_GENERATIVE_AI_API_KEY: "",
};
const compose = [
  "compose",
  "--project-name",
  project,
  "--env-file",
  ".env.example",
  "-f",
  "compose.production.yml",
  "-f",
  "compose.verify.yml",
];
function docker(args, check = true) {
  const child = spawnSync("docker", args, { stdio: "inherit", env });
  if (check && child.status !== 0)
    throw new Error(
      `Docker ${args[0]} failed (exit ${child.status ?? "unknown"}).`,
    );
}
try {
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "--mount",
    `type=bind,src=${tls},dst=/tls`,
    "--entrypoint",
    "openssl",
    env.OPS_IMAGE,
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "2",
    "-subj",
    "/CN=nginx",
    "-addext",
    "subjectAltName=DNS:nginx,DNS:fixtures,DNS:other-site",
    "-keyout",
    "/tls/key.pem",
    "-out",
    "/tls/cert.pem",
  ]);
  docker([
    "run",
    "--rm",
    "--network",
    "none",
    "-e",
    "APP_HOST=nginx",
    "-e",
    "NGINX_ENVSUBST_FILTER=^APP_HOST$",
    "--mount",
    `type=bind,src=${tls},dst=/certificates,readonly`,
    "--mount",
    `type=bind,src=${resolve("nginx/production.conf.template")},dst=/etc/nginx/templates/default.conf.template,readonly`,
    "--mount",
    `type=bind,src=${resolve("nginx/proxy.conf")},dst=/etc/nginx/relay-proxy.conf,readonly`,
    "--entrypoint",
    "/bin/sh",
    "nginx:1.28-alpine",
    "-ec",
    "mkdir -p /etc/letsencrypt/live/nginx; ln -s /certificates/cert.pem /etc/letsencrypt/live/nginx/fullchain.pem; ln -s /certificates/key.pem /etc/letsencrypt/live/nginx/privkey.pem; /docker-entrypoint.sh nginx -t",
  ]);
  docker([
    ...compose,
    "up",
    "-d",
    "--no-build",
    "--wait",
    "--wait-timeout",
    "180",
    "nginx",
    "worker",
  ]);
  docker([...compose, "run", "--rm", "--no-deps", "browser"]);
  if (process.argv.includes("--load"))
    docker([
      ...compose,
      "run",
      "--rm",
      "--no-deps",
      "browser",
      "node",
      "scripts/load-test.mjs",
    ]);
  docker([
    ...compose,
    "exec",
    "-T",
    "postgres",
    "sh",
    "-ec",
    'archive=$(mktemp); pg_dump -U relay -d relay -Fc -f "$archive"; createdb -U relay relay_restore; pg_restore -U relay --exit-on-error --no-owner --no-acl -d relay_restore "$archive"; test "$(psql -U relay -d relay_restore -Atc \'select count(*) from "_prisma_migrations" where finished_at is not null\')" -ge 8; rm -f "$archive"; echo "PostgreSQL dump restored and migration history verified."',
  ]);
} catch (error) {
  console.error(error.message);
  docker([...compose, "ps", "-a"], false);
  docker([...compose, "logs", "--tail", "60"], false);
  process.exitCode = 1;
} finally {
  docker([...compose, "down", "--volumes", "--remove-orphans"], false);
  rmSync(tls, { recursive: true, force: true });
}
