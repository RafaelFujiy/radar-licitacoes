import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import {
  HealthzResponseSchema,
  ReadyzResponseSchema,
  type CheckStatus,
  type HealthzResponse,
  type ReadyzResponse,
} from "@radar/shared";
import type { PrismaClient } from "@radar/db";
import { registrarRotaEditais } from "./editais.js";
import { registrarRotaProntidao } from "./perguntas/prontidao.js";
import { registrarRotaPerguntas } from "./perguntas/rota.js";
import { registrarRotaPerguntasStream } from "./perguntas/stream.js";
import type { DepsPerguntas } from "./perguntas/fluxo.js";
import { registrarRotaDocumentos, type OpcoesArquivo } from "./documentos.js";
import { comTimeout, TIMEOUT_CHECK_MS, type ReadinessCheck } from "./readiness.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  /** Dependências conferidas pelo /readyz. */
  checks?: ReadinessCheck[];
  /** Cliente do banco; sem ele a rota /editais não é registrada. */
  db?: PrismaClient;
  /** IA e fila de indexação; sem eles (ou sem `db`) a rota de perguntas não é registrada. */
  perguntas?: Omit<DepsPerguntas, "db">;
  /** Download do PDF (limite e timeout; `fetchFn` é a injeção dos testes). Sem `db`, a rota não é registrada. */
  arquivo?: OpcoesArquivo;
  /** Chamado quando a aplicação fecha (conexões abertas pelo servidor). */
  aoFechar?: () => Promise<void>;
}

/** Monta a aplicação sem abrir porta: o servidor chama listen(), os testes chamam inject(). */
export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });
  const checks = opts.checks ?? [];

  app.get("/healthz", () => {
    // O tipo vem do shared: se o contrato mudar, este objeto deixa de compilar.
    const body: HealthzResponse = { status: "ok" };
    return HealthzResponseSchema.parse(body);
  });

  app.get("/readyz", async (_req, reply) => {
    const resultados = await Promise.all(
      checks.map(async ({ nome, verificar }): Promise<[string, CheckStatus]> => {
        try {
          await comTimeout(verificar(), TIMEOUT_CHECK_MS);
          return [nome, "ok"];
        } catch (err) {
          app.log.warn({ err, dependencia: nome }, "readyz: dependência falhou");
          return [nome, "falhou"];
        }
      }),
    );

    const pronto = resultados.every(([, status]) => status === "ok");
    const body: ReadyzResponse = { status: pronto ? "ok" : "indisponivel", checks: Object.fromEntries(resultados) };
    return reply.code(pronto ? 200 : 503).send(ReadyzResponseSchema.parse(body));
  });

  if (opts.db) registrarRotaEditais(app, opts.db);
  if (opts.db && opts.perguntas) {
    registrarRotaPerguntas(app, { db: opts.db, ...opts.perguntas });
    registrarRotaPerguntasStream(app, { db: opts.db, ...opts.perguntas });
    registrarRotaProntidao(app, { db: opts.db, filaIndexacao: opts.perguntas.filaIndexacao });
  }
  if (opts.db && opts.arquivo) registrarRotaDocumentos(app, opts.db, opts.arquivo);

  if (opts.aoFechar) {
    const fechar = opts.aoFechar;
    app.addHook("onClose", async () => fechar());
  }

  return app;
}
