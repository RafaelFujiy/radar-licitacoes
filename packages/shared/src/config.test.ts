import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ConfigError, loadConfig } from "./config.js";

const schema = z.object({
  DATABASE_URL: z.url(),
  API_PORT: z.coerce.number().int().positive().default(3001),
});

describe("loadConfig", () => {
  it("devolve a configuração tipada quando tudo está certo", () => {
    const config = loadConfig(schema, { DATABASE_URL: "postgresql://u:p@localhost:5433/db", API_PORT: "4000" });

    expect(config).toEqual({ DATABASE_URL: "postgresql://u:p@localhost:5433/db", API_PORT: 4000 });
  });

  it("usa o valor padrão quando a variável opcional não existe", () => {
    expect(loadConfig(schema, { DATABASE_URL: "postgresql://localhost/db" }).API_PORT).toBe(3001);
  });

  it("diz o nome da variável obrigatória que falta", () => {
    expect(() => loadConfig(schema, {})).toThrow(/DATABASE_URL: obrigatória e não definida/);
  });

  it("lista todas as variáveis com problema de uma vez", () => {
    try {
      loadConfig(schema, { DATABASE_URL: "não é url", API_PORT: "abc" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const { problemas } = err as ConfigError;
      expect(problemas).toHaveLength(2);
      expect(problemas[0]).toMatch(/^DATABASE_URL:/);
      expect(problemas[1]).toMatch(/^API_PORT:/);
    }
  });
});
