import { ConfigError } from "@radar/shared";
import { describe, expect, it } from "vitest";
import { loadIaConfig } from "./config.js";

describe("loadIaConfig", () => {
  it("usa anthropic e teto de 120.000 por padrão e exige as duas chaves", () => {
    expect(() => loadIaConfig({})).toThrow(ConfigError);
    const config = loadIaConfig({ ANTHROPIC_API_KEY: "sk-ant-ficticia", OPENAI_API_KEY: "sk-ficticia" });
    expect(config.IA_PROVEDOR).toBe("anthropic");
    expect(config.IA_TETO_DIARIO_MICRODOLARES).toBe(120_000);
  });

  it("com ollama exige só a chave da OpenAI (embedding), não a da Anthropic", () => {
    const config = loadIaConfig({ IA_PROVEDOR: "ollama", OPENAI_API_KEY: "sk-ficticia" });
    expect(config.OLLAMA_URL).toBe("http://localhost:11434/v1");
    expect(() => loadIaConfig({ IA_PROVEDOR: "ollama" })).toThrow(/OPENAI_API_KEY/);
  });

  it("com o provedor falso não exige chave nenhuma", () => {
    expect(loadIaConfig({ IA_PROVEDOR: "falso" }).IA_PROVEDOR).toBe("falso");
  });

  it("aceita teto customizado e recusa provedor desconhecido", () => {
    expect(
      loadIaConfig({ IA_PROVEDOR: "falso", IA_TETO_DIARIO_MICRODOLARES: "5000" }).IA_TETO_DIARIO_MICRODOLARES,
    ).toBe(5000);
    expect(() => loadIaConfig({ IA_PROVEDOR: "gpt" })).toThrow(ConfigError);
  });
});
