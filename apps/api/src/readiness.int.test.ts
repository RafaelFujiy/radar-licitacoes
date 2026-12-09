import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { criarVerificacoes } from "./readiness.js";

describe("GET /readyz com Postgres e Redis reais", () => {
  let postgres: StartedPostgreSqlContainer;
  let redis: StartedRedisContainer;
  let app: FastifyInstance;

  beforeAll(async () => {
    [postgres, redis] = await Promise.all([
      new PostgreSqlContainer("pgvector/pgvector:pg16").start(),
      new RedisContainer("redis:7-alpine").start(),
    ]);
    const { checks, fechar } = criarVerificacoes({
      DATABASE_URL: postgres.getConnectionUri(),
      REDIS_URL: redis.getConnectionUrl(),
    });
    app = buildApp({ checks, aoFechar: fechar });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all([postgres?.stop(), redis?.stop()]);
  });

  it("responde 200 quando Postgres e Redis respondem", async () => {
    const res = await app.inject({ method: "GET", url: "/readyz" });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", checks: { postgres: "ok", redis: "ok" } });
  });

  it("responde 503 com o Redis parado e o Postgres ainda ok", async () => {
    await redis.stop();

    const res = await app.inject({ method: "GET", url: "/readyz" });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: "indisponivel", checks: { postgres: "ok", redis: "falhou" } });
  });
});
