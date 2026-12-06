import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { criarClienteDb, type PrismaClient } from "./index.js";

const pastaMigrations = fileURLToPath(new URL("../prisma/migrations/", import.meta.url));

export interface BancoDeTeste {
  /** Cliente Prisma ligado ao banco descartável. */
  db: PrismaClient;
  databaseUrl: string;
  /** Fecha o cliente e destrói o container. */
  encerrar: () => Promise<void>;
}

/** Aplica, em ordem, o migration.sql de cada pasta de prisma/migrations (o que `migrate deploy` faz). */
async function aplicarMigrations(databaseUrl: string): Promise<void> {
  const pastas = (await readdir(pastaMigrations, { withFileTypes: true }))
    .filter((entrada) => entrada.isDirectory())
    .map((entrada) => entrada.name)
    .sort();
  const conexao = new pg.Client({ connectionString: databaseUrl });
  await conexao.connect();
  try {
    for (const pasta of pastas) {
      // Sem parâmetros o pg usa o protocolo simples, que aceita vários comandos no mesmo texto.
      await conexao.query(await readFile(`${pastaMigrations}${pasta}/migration.sql`, "utf8"));
    }
  } finally {
    await conexao.end();
  }
}

/** Sobe um Postgres 16 com pgvector descartável (Testcontainers), aplica as migrations e devolve o cliente. */
export async function iniciarBancoDeTeste(): Promise<BancoDeTeste> {
  const container = await new PostgreSqlContainer("pgvector/pgvector:pg16").start();
  const databaseUrl = container.getConnectionUri();
  try {
    await aplicarMigrations(databaseUrl);
  } catch (erro) {
    await container.stop();
    throw erro;
  }
  const db = criarClienteDb(databaseUrl);
  return {
    db,
    databaseUrl,
    encerrar: async () => {
      await db.$disconnect();
      await container.stop();
    },
  };
}
