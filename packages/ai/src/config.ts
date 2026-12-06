import { loadConfig } from "@radar/shared";
import { z } from "zod";

/** Provedor do chat. O embedding sempre usa a API da OpenAI, qualquer que seja este valor (ADR 0004). */
export const PROVEDORES = ["anthropic", "ollama", "falso"] as const;

/** Chave de API: `NOME=` vazio no `.env` conta como ausente. A exigência é por operação (ver `servico.ts`). */
const chaveOpcional = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional());

export const IaConfigSchema = z.object({
  IA_PROVEDOR: z.enum(PROVEDORES).default("anthropic"),
  /** Só o chat com `IA_PROVEDOR=anthropic` usa esta chave. */
  ANTHROPIC_API_KEY: chaveOpcional,
  /** Só o embedding usa esta chave. */
  OPENAI_API_KEY: chaveOpcional,
  /** Endpoint OpenAI-compatível do Ollama (termina em /v1). */
  OLLAMA_URL: z.url().default("http://localhost:11434/v1"),
  OLLAMA_MODELO: z.string().min(1).default("llama3.2"),
  /** Teto de gasto por dia UTC, em micro-dólares (120.000 = US$ 0,12). */
  IA_TETO_DIARIO_MICRODOLARES: z.coerce.number().int().min(0).default(120_000),
});

export type IaConfig = z.infer<typeof IaConfigSchema>;

export function loadIaConfig(env?: Record<string, string | undefined>): IaConfig {
  return loadConfig(IaConfigSchema, env);
}
