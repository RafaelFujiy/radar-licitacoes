import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import {
  HealthzResponseSchema,
  ReadyzResponseSchema,
  type CheckStatus,
  type HealthzResponse,
  type ReadyzResponse,
} from "@radar/shared";
import { comTimeout, TIMEOUT_CHECK_MS, type ReadinessCheck } from "./readiness.js";

export interface AppOptions {
  logger?: FastifyServerOptions["logger"];
  /** Dependências conferidas pelo /readyz. */
  checks?: ReadinessCheck[];
  /** Chamado quando a aplicação fecha (conexões abertas pelo servidor). */
  aoFechar?: () => Promise<void>;
}

/** Monta a aplicação sem abrir porta: o servidor chama listen(), os testes chamam inject(). */
export function buildApp(opts: AppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });
  const checks = opts.checks ?? [];

  app.get("/healthz", async () => {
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

  if (opts.aoFechar) {
    const fechar = opts.aoFechar;
    app.addHook("onClose", async () => fechar());
  }

  return app;
}
