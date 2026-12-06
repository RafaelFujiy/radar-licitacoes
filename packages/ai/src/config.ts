import { loadConfig } from "@radar/shared";
import { z } from "zod";

/** Provedor do chat. O embedding sempre usa a API da OpenAI, qualquer que seja este valor (ADR 0004). */
export const PROVEDORES = ["anthropic", "ollama", "falso"] as const;

export const IaConfigSchema = z
  .object({
    IA_PROVEDOR: z.enum(PROVEDORES).default("anthropic"),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    /** Endpoint OpenAI-compatível do Ollama (termina em /v1). */
    OLLAMA_URL: z.url().default("http://localhost:11434/v1"),
    OLLAMA_MODELO: z.string().min(1).default("llama3.2"),
    /** Teto de gasto por dia UTC, em micro-dólares (120.000 = US$ 0,12). */
    IA_TETO_DIARIO_MICRODOLARES: z.coerce.number().int().min(0).default(120_000),
  })
  .superRefine((env, ctx) => {
    const exigidas: string[] = [];
    // Só o provedor "falso" dispensa a chave do embedding; ollama e anthropic embedam pela OpenAI.
    if (env.IA_PROVEDOR !== "falso" && !env.OPENAI_API_KEY) exigidas.push("OPENAI_API_KEY");
    if (env.IA_PROVEDOR === "anthropic" && !env.ANTHROPIC_API_KEY) exigidas.push("ANTHROPIC_API_KEY");
    for (const nome of exigidas) {
      ctx.addIssue({
        code: "custom",
        path: [nome],
        message: `obrigatória quando IA_PROVEDOR=${env.IA_PROVEDOR}`,
      });
    }
  });

export type IaConfig = z.infer<typeof IaConfigSchema>;

export function loadIaConfig(env?: Record<string, string | undefined>): IaConfig {
  return loadConfig(IaConfigSchema, env);
}
