import { z } from "zod";

/** Resposta do GET /health da api. Vive aqui para api e web usarem o mesmo contrato. */
export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;
