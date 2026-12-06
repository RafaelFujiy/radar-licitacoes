import { describe, expect, it } from "vitest";
import { opcoesRedis } from "./redis.js";

describe("opcoesRedis", () => {
  it("lê host, porta e banco da URL", () => {
    expect(opcoesRedis("redis://127.0.0.1:6380/2")).toMatchObject({ host: "127.0.0.1", port: 6380, db: 2 });
  });

  it("usa porta 6379 e banco 0 por padrão, sem senha", () => {
    const o = opcoesRedis("redis://localhost");
    expect(o).toMatchObject({ host: "localhost", port: 6379, db: 0 });
    expect(o).not.toHaveProperty("password");
  });

  it("liga TLS em rediss:// e decodifica a senha", () => {
    expect(opcoesRedis("rediss://u:p%40ss@host:6379")).toMatchObject({ username: "u", password: "p@ss", tls: {} });
  });
});
