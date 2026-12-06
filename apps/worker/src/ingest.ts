import { parseArgs } from "node:util";
import { criarClienteDb } from "@radar/db";
import { ConfigError } from "@radar/shared";
import { loadWorkerConfig } from "./config.js";
import { criarFilas } from "./filas/filas.js";
import { opcoesRedis } from "./filas/redis.js";
import { lerDataIso } from "./ingestao/data.js";
import { ingerirPeriodo } from "./ingestao/ingerir.js";
import { log } from "./log.js";
import { criarPncpCliente } from "./pncp/fabrica.js";

/** `pnpm ingest --data AAAA-MM-DD`: ingere um dia na hora, sem passar pelo agendamento. */
async function main(): Promise<number> {
  const { values } = parseArgs({
    // o pnpm repassa um "--" antes dos argumentos do script
    args: process.argv.slice(2).filter((a) => a !== "--"),
    options: { data: { type: "string" } },
    strict: true,
  });
  if (!values.data) {
    log("error", "Informe o dia: pnpm ingest --data AAAA-MM-DD");
    return 2;
  }
  const dia = lerDataIso(values.data);
  const config = loadWorkerConfig();

  const db = criarClienteDb(config.DATABASE_URL);
  const filas = criarFilas(opcoesRedis(config.REDIS_URL), {
    cron: config.INGESTAO_CRON,
    tz: config.INGESTAO_TZ,
    tentativas: config.INGESTAO_TENTATIVAS,
    backoffMs: config.INGESTAO_BACKOFF_MS,
  });
  try {
    const resumo = await ingerirPeriodo(dia, dia, {
      db,
      pncp: criarPncpCliente(config),
      filaDocumentos: filas.documentos,
      log,
    });
    log("info", `ingestão de ${values.data}`, { ...resumo });
    return 0;
  } finally {
    await Promise.all([filas.ingestao.close(), filas.documentos.close(), filas.indexacao.close(), db.$disconnect()]);
  }
}

main().then(
  (codigo) => process.exit(codigo),
  (erro: unknown) => {
    const msg = erro instanceof Error ? erro.message : String(erro);
    log("error", erro instanceof ConfigError || erro instanceof RangeError ? msg : `ingestão falhou: ${msg}`);
    process.exit(1);
  },
);
