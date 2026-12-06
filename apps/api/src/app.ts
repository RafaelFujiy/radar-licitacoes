import Fastify, { type FastifyInstance } from "fastify";
import { HealthResponseSchema, type HealthResponse } from "@radar/shared";

/** Monta a aplicação sem abrir porta: o servidor chama listen(), os testes chamam inject(). */
export function buildApp(opts: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: opts.logger ?? false });

  app.get("/health", async (): Promise<HealthResponse> => HealthResponseSchema.parse({ status: "ok" }));

  return app;
}
