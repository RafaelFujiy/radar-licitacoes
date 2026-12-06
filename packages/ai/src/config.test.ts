import { ConfigError } from "@radar/shared";
import { describe, expect, it } from "vitest";
import { loadIaConfig } from "./config.js";

describe("loadIaConfig", () => {
  it("usa anthropic e teto de 120.000 por padrão, e a carga não exige chave (a exigência é por operação)", () => {
    const config = loadIaConfig({});
    expect(config.IA_PROVEDOR).toBe("anthropic");
    expect(config.IA_TETO_DIARIO_MICRODOLARES).toBe(120_000);
  });

  it("chave vazia no .env conta como ausente", () => {
    expect(loadIaConfig({ ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "sk-ficticia" }).ANTHROPIC_API_KEY).toBeUndefined();
  });

  it("aceita teto customizado e recusa provedor desconhecido", () => {
    expect(
      loadIaConfig({ IA_PROVEDOR: "falso", IA_TETO_DIARIO_MICRODOLARES: "5000" }).IA_TETO_DIARIO_MICRODOLARES,
    ).toBe(5000);
    expect(() => loadIaConfig({ IA_PROVEDOR: "gpt" })).toThrow(ConfigError);
  });
});
