import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { ambienteComBancoE2e, NOME_BANCO_E2E, urlAdmin } from "./config.js";

/** Cria o banco `radar_e2e` se não existir e aplica as migrações do Prisma (`migrate deploy`, idempotente). */
export default async function globalSetup(): Promise<void> {
  const admin = new pg.Client({ connectionString: urlAdmin() });
  await admin.connect();
  try {
    const existe = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [NOME_BANCO_E2E]);
    // CREATE DATABASE não aceita parâmetro; o nome é uma constante nossa.
    if (existe.rowCount === 0) await admin.query(`CREATE DATABASE ${NOME_BANCO_E2E}`);
  } finally {
    await admin.end();
  }

  // O prisma.config.ts carrega o .env da raiz sem sobrescrever o que já está no ambiente: a URL abaixo vence.
  execFileSync("pnpm", ["--filter", "@radar/db", "migrate:deploy"], {
    cwd: fileURLToPath(new URL("../../..", import.meta.url)),
    env: ambienteComBancoE2e(),
    stdio: "inherit",
  });
}
