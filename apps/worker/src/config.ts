import { loadConfig } from "@radar/shared";
import { z } from "zod";

export const WorkerConfigSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  /** API de consultas (contratações por data de publicação). */
  PNCP_CONSULTA_URL: z.url().default("https://pncp.gov.br/api/consulta"),
  /** API do PNCP que lista os arquivos de uma contratação (fica em outro prefixo). */
  PNCP_API_URL: z.url().default("https://pncp.gov.br/pncp-api"),
  /** Recorte da Fase 1: SP e pregão eletrônico (código 6 na tabela de modalidades do PNCP). */
  PNCP_UF: z.string().length(2).default("SP"),
  PNCP_MODALIDADE: z.coerce.number().int().positive().default(6),
  PNCP_TENTATIVAS: z.coerce.number().int().min(1).max(10).default(5),
  PNCP_TIMEOUT_MS: z.coerce.number().int().min(100).default(15_000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export function loadWorkerConfig(env?: Record<string, string | undefined>): WorkerConfig {
  return loadConfig(WorkerConfigSchema, env);
}
