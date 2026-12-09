import { z } from "zod";

/** Nota e posição (1 = melhor) de um trecho numa das duas buscas. */
export const NotaBuscaSchema = z.object({
  /** Vetorial: similaridade de cosseno (1 - distância). Palavra: `ts_rank`. Só compara dentro da mesma busca. */
  nota: z.number(),
  posicao: z.number().int().min(1),
});
export type NotaBusca = z.infer<typeof NotaBuscaSchema>;

/**
 * Um trecho de edital devolvido pela busca híbrida. `vetorial` ou `palavra` é `null` quando o trecho
 * não apareceu naquela busca; `rrf` é a nota da fusão (maior = mais relevante).
 */
export const TrechoEncontradoSchema = z.object({
  chunkId: z.uuid(),
  documentoId: z.uuid(),
  pagina: z.number().int().min(1),
  conteudo: z.string(),
  vetorial: NotaBuscaSchema.nullable(),
  palavra: NotaBuscaSchema.nullable(),
  rrf: z.number().positive(),
});
export type TrechoEncontrado = z.infer<typeof TrechoEncontradoSchema>;
