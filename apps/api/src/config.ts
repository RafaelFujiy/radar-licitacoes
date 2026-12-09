import { loadConfig } from "@radar/shared";
import { DownloadConfigSchema } from "@radar/shared/download";
import { z } from "zod";

export const ApiConfigSchema = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  })
  .extend(DownloadConfigSchema.shape); // limite de tamanho e timeout do download do PDF (`GET /documentos/:id/arquivo`)

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export function loadApiConfig(env?: Record<string, string | undefined>): ApiConfig {
  return loadConfig(ApiConfigSchema, env);
}
