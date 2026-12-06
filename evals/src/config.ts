import { loadIaConfig, type IaConfig } from "@radar/ai";
import { loadConfig } from "@radar/shared";
import { z } from "zod";

/** O eval mede o modelo de verdade: o provedor do chat é sempre a Anthropic, seja qual for o `IA_PROVEDOR` do `.env`. */
export function loadIaConfigDoEval(): IaConfig {
  return loadIaConfig({ ...process.env, IA_PROVEDOR: "anthropic" });
}

const ExportarConfigSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

/** Banco de onde o `exportar` lê as páginas dos editais (o do `.env`: o Postgres local do docker-compose). */
export function loadExportarConfig(): z.infer<typeof ExportarConfigSchema> {
  return loadConfig(ExportarConfigSchema);
}
