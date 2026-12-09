import { loadConfig } from "@radar/shared";
import { z } from "zod";

export const WebConfigSchema = z.object({
  /** Endereço da api, chamada direto pelos server components (sem BFF; só roda no servidor). */
  API_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:3001"),
});

export type WebConfig = z.infer<typeof WebConfigSchema>;

export function loadWebConfig(env?: Record<string, string | undefined>): WebConfig {
  return loadConfig(WebConfigSchema, env);
}
