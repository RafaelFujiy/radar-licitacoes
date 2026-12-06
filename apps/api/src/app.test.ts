import { afterAll, describe, expect, it } from "vitest";
import type { ReadyzResponse } from "@radar/shared";
import { buildApp } from "./app.js";

describe("GET /healthz", () => {
  const app = buildApp();
  afterAll(() => app.close());

  it("responde 200 com status ok sem conferir dependências", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "quebrado-de-proposito" });
  });
});

describe("GET /readyz", () => {
  it("responde 503 dizendo qual dependência falhou", async () => {
    const app = buildApp({
      checks: [
        { nome: "postgres", verificar: async () => {} },
        { nome: "redis", verificar: async () => Promise.reject(new Error("ECONNREFUSED")) },
      ],
    });

    const res = await app.inject({ method: "GET", url: "/readyz" });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: "indisponivel", checks: { postgres: "ok", redis: "falhou" } });
    await app.close();
  });

  it("conta como falha a dependência que não responde no prazo", async () => {
    const app = buildApp({ checks: [{ nome: "travado", verificar: () => new Promise(() => {}) }] });

    const res = await app.inject({ method: "GET", url: "/readyz" });

    expect(res.statusCode).toBe(503);
    expect(res.json<ReadyzResponse>().checks).toEqual({ travado: "falhou" });
    await app.close();
  }, 5000);
});
