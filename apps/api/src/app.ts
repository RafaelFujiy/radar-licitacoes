import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { HealthResponseSchema, type HealthResponse } from "@radar/shared";

/** Monta a aplicação sem abrir porta: o servidor chama listen(), os testes chamam inject(). */
export function buildApp(opts: { logger?: FastifyServerOptions["logger"] } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });

  app.get("/health", async () => {
    // O tipo vem do shared: se o contrato mudar, este objeto deixa de compilar.
    const body: HealthResponse = { status: "ok" };
    return HealthResponseSchema.parse(body);
  });

  return app;
}
