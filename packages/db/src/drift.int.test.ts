import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linhasDeDrift } from "./drift.js";
import { iniciarBancoDeTeste, type BancoDeTeste } from "./testing.js";

const executar = promisify(execFile);
const pastaDoPacote = fileURLToPath(new URL("..", import.meta.url));

describe("drift entre as migrations e o schema.prisma", () => {
  let banco: BancoDeTeste;

  beforeAll(async () => {
    banco = await iniciarBancoDeTeste();
  }, 120_000);
  afterAll(() => banco.encerrar());

  it("não há diferença além dos índices em SQL cru", async () => {
    // `env` define o DATABASE_URL só para este processo; o lint proíbe ler process.env fora do config.
    const { stdout } = await executar(
      "env",
      [
        `DATABASE_URL=${banco.databaseUrl}`,
        "pnpm",
        "exec",
        "prisma",
        "migrate",
        "diff",
        "--from-config-datasource",
        "--to-schema",
        "prisma/schema.prisma",
        "--script",
      ],
      { cwd: pastaDoPacote },
    );

    expect(
      linhasDeDrift(stdout),
      "schema.prisma e migrations divergem: crie uma migração (docs/como-trabalhar.md, seção Migrações)",
    ).toEqual([]);
  }, 60_000);
});
