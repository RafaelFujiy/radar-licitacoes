import { z } from "zod";

/** GET /healthz: o processo está vivo. Não confere dependências. */
export const HealthzResponseSchema = z.object({
  status: z.literal("ok"),
});
export type HealthzResponse = z.infer<typeof HealthzResponseSchema>;

export const CheckStatusSchema = z.enum(["ok", "falhou"]);
export type CheckStatus = z.infer<typeof CheckStatusSchema>;

/** GET /readyz: o processo consegue atender (Postgres e Redis respondendo). */
export const ReadyzResponseSchema = z.object({
  status: z.enum(["ok", "indisponivel"]),
  checks: z.record(z.string(), CheckStatusSchema),
});
export type ReadyzResponse = z.infer<typeof ReadyzResponseSchema>;
