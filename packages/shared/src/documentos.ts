import { z } from "zod";

/** Por que um documento terminou em `erro`. Espelha o enum `motivo_erro` do Postgres (packages/db). */
export const MotivoErroSchema = z.enum(["FORMATO_NAO_SUPORTADO", "PDF_SEM_TEXTO", "DOWNLOAD_FALHOU", "PDF_CORROMPIDO"]);
export type MotivoErro = z.infer<typeof MotivoErroSchema>;
