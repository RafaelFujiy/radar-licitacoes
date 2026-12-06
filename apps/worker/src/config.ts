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
  /** Agendamento da ingestão diária (cron de 5 campos) e o fuso em que ele vale. */
  INGESTAO_CRON: z.string().min(1).default("0 6 * * *"),
  INGESTAO_TZ: z.string().min(1).default("America/Sao_Paulo"),
  /** Tentativas do job de ingestão (a primeira execução conta) e espera base do backoff exponencial. */
  INGESTAO_TENTATIVAS: z.coerce.number().int().min(1).max(10).default(3),
  INGESTAO_BACKOFF_MS: z.coerce.number().int().min(10).default(60_000),
  /** Documentos: limite de tamanho (50 MB), timeout do download, limiar de PDF sem texto e paralelismo. */
  DOCUMENTOS_TAMANHO_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(50 * 1024 * 1024),
  DOCUMENTOS_TIMEOUT_MS: z.coerce.number().int().min(100).default(120_000),
  DOCUMENTOS_MIN_CARACTERES_POR_PAGINA: z.coerce.number().min(0).default(100),
  DOCUMENTOS_CONCORRENCIA: z.coerce.number().int().min(1).max(32).default(4),
  DOCUMENTOS_TENTATIVAS: z.coerce.number().int().min(1).max(10).default(3),
  DOCUMENTOS_BACKOFF_MS: z.coerce.number().int().min(10).default(30_000),
  /** Indexação: chunk de 500 tokens com 15% de sobreposição (ADR 0005), textos por chamada de embedding. */
  INDEXACAO_CHUNK_TOKENS: z.coerce.number().int().min(50).max(2000).default(500),
  INDEXACAO_SOBREPOSICAO_PERCENTUAL: z.coerce.number().int().min(0).max(50).default(15),
  INDEXACAO_LOTE_EMBEDDINGS: z.coerce.number().int().min(1).max(2048).default(100),
  INDEXACAO_CONCORRENCIA: z.coerce.number().int().min(1).max(16).default(2),
  INDEXACAO_TENTATIVAS: z.coerce.number().int().min(1).max(10).default(3),
  INDEXACAO_BACKOFF_MS: z.coerce.number().int().min(10).default(30_000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export function loadWorkerConfig(env?: Record<string, string | undefined>): WorkerConfig {
  return loadConfig(WorkerConfigSchema, env);
}
