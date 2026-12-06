import { z } from "zod";

/** Um edital de referência exportado do banco local: só o texto já extraído das páginas, nunca o PDF. */
export const EditalExportadoSchema = z.object({
  id: z.string().min(1),
  orgao: z.string(),
  objeto: z.string(),
  documentos: z
    .array(
      z.object({
        nome: z.string().min(1),
        paginas: z.array(z.object({ numero: z.number().int().min(1), texto: z.string() })).min(1),
      }),
    )
    .min(1),
});

export type EditalExportado = z.infer<typeof EditalExportadoSchema>;
