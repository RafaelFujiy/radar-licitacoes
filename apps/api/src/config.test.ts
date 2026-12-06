import { describe, expect, it } from "vitest";
import { loadApiConfig } from "./config.js";

const valido = {
  DATABASE_URL: "postgresql://radar:radar@127.0.0.1:5433/radar",
  REDIS_URL: "redis://127.0.0.1:6379",
};

describe("configuração da api", () => {
  it("aceita o .env.example e aplica os padrões", () => {
    expect(loadApiConfig(valido)).toEqual({
      ...valido,
      API_PORT: 3001,
      LOG_LEVEL: "info",
      // O download do PDF usa os mesmos limites do worker: 50 MB e 2 minutos.
      DOCUMENTOS_TAMANHO_MAX_BYTES: 50 * 1024 * 1024,
      DOCUMENTOS_TIMEOUT_MS: 120_000,
    });
  });

  it("recusa subir sem DATABASE_URL", () => {
    expect(() => loadApiConfig({ REDIS_URL: valido.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it("recusa URL de banco que não é postgres", () => {
    expect(() => loadApiConfig({ ...valido, DATABASE_URL: "mysql://localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("recusa porta fora do intervalo", () => {
    expect(() => loadApiConfig({ ...valido, API_PORT: "70000" })).toThrow(/API_PORT/);
  });
});
