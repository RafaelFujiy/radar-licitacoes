import { z } from "zod";

const PerguntaResultadoSchema = z.object({
  id: z.string(),
  certa: z.boolean(),
  acertoResposta: z.boolean().nullable(),
  acertoPagina: z.boolean().nullable(),
  recusaCorreta: z.boolean().nullable(),
  resposta: z.string(),
  citacoes: z.array(z.object({ documento: z.string(), pagina: z.number().int() })),
  custoMicrodolares: z.number().int(),
  latenciaMs: z.number().int(),
});

/** O que uma rodada do eval produz; o `ultimo.json` é um desses, guardado para comparar com a próxima rodada. */
export const ResultadoEvalSchema = z.object({
  geradoEm: z.iso.datetime(),
  promptVersao: z.string(),
  modeloChat: z.string(),
  modeloEmbedding: z.string(),
  resumo: z.object({
    perguntas: z.number().int(),
    certas: z.number().int(),
    nota: z.number(),
    acertoPagina: z.number().nullable(),
    recusaCorreta: z.number().nullable(),
    custoMedioMicrodolares: z.number().int(),
    latenciaMediaMs: z.number().int(),
  }),
  /** Gasto só para indexar os editais (embeddings), fora da média por pergunta. */
  custoIndexacaoMicrodolares: z.number().int(),
  perguntas: z.array(PerguntaResultadoSchema),
});

export type ResultadoEval = z.infer<typeof ResultadoEvalSchema>;
export type PerguntaResultado = ResultadoEval["perguntas"][number];
