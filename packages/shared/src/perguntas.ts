import { z } from "zod";

export const PERGUNTA_MIN = 3;
export const PERGUNTA_MAX = 500;

/** Corpo de `POST /editais/:id/perguntas`. O trim vem antes dos limites: "  oi " conta como 2 caracteres. */
export const PerguntarEditalBodySchema = z.object({
  pergunta: z.string().trim().min(PERGUNTA_MIN).max(PERGUNTA_MAX),
});
export type PerguntarEditalBody = z.infer<typeof PerguntarEditalBodySchema>;

/** Parâmetros de rota: o id do edital. */
export const PerguntarEditalParamsSchema = z.object({ id: z.uuid() });

/** Uma citação da resposta: a página do edital que sustenta a afirmação e o trecho que a IA recebeu dela. */
export const CitacaoSchema = z.object({
  pagina: z.number().int().min(1),
  trecho: z.string(),
});
export type Citacao = z.infer<typeof CitacaoSchema>;

/** Custo da pergunta (embedding da pergunta + resposta do chat), em micro-dólares (1 US$ = 1.000.000), como string. */
export const CustoPerguntaSchema = z.object({
  microdolares: z.string().regex(/^\d+$/),
  tokensEntrada: z.number().int().min(0),
  tokensSaida: z.number().int().min(0),
});
export type CustoPergunta = z.infer<typeof CustoPerguntaSchema>;

/** 200: a resposta com as citações `[p. N]` já conferidas contra os trechos entregues ao modelo. */
export const PerguntarEditalResponseSchema = z.object({
  resposta: z.string(),
  citacoes: z.array(CitacaoSchema),
  custo: CustoPerguntaSchema,
});
export type PerguntarEditalResponse = z.infer<typeof PerguntarEditalResponseSchema>;

/** 409: o edital ainda não foi indexado; a indexação foi pedida e o cliente tenta de novo depois. */
export const EditalIndexandoResponseSchema = z.object({ status: z.literal("indexando") });
export type EditalIndexandoResponse = z.infer<typeof EditalIndexandoResponseSchema>;

/** Corpo de erro das demais respostas (400, 404, 429, 502). `problemas` só vem no 400. */
export const ErroPerguntaResponseSchema = z.object({
  erro: z.enum(["pergunta_invalida", "edital_nao_encontrado", "teto_diario_atingido", "provedor_indisponivel"]),
  mensagem: z.string(),
  problemas: z.array(z.string()).optional(),
});
export type ErroPerguntaResponse = z.infer<typeof ErroPerguntaResponseSchema>;
