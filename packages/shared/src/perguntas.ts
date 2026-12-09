import { z } from "zod";
import { MotivoErroSchema } from "./documentos.js";

export const PERGUNTA_MIN = 3;
export const PERGUNTA_MAX = 500;

/** Corpo de `POST /editais/:id/perguntas`. O trim vem antes dos limites: "  oi " conta como 2 caracteres. */
export const PerguntarEditalBodySchema = z.object({
  pergunta: z.string().trim().min(PERGUNTA_MIN).max(PERGUNTA_MAX),
});
export type PerguntarEditalBody = z.infer<typeof PerguntarEditalBodySchema>;

/** Parâmetros de rota: o id do edital. */
export const PerguntarEditalParamsSchema = z.object({ id: z.uuid() });

/**
 * Uma citação da resposta: o documento e a página do edital que sustentam a afirmação e o trecho que a IA recebeu dela.
 * O `documentoId` é o que o front usa para abrir o PDF (`/documentos/:id/arquivo#page=N`).
 */
export const CitacaoSchema = z.object({
  documentoId: z.uuid(),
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

/**
 * 409: o edital ainda não tem trechos para responder; o cliente tenta de novo depois.
 * - `indexando`: há documento extraído e a indexação foi pedida;
 * - `processando`: os documentos ainda estão sendo baixados ou lidos; nada foi enfileirado, e a próxima pergunta pede a indexação.
 */
export const EditalNaoProntoResponseSchema = z.object({ status: z.enum(["indexando", "processando"]) });
export type EditalNaoProntoResponse = z.infer<typeof EditalNaoProntoResponseSchema>;

/**
 * 422: estado final. O edital não tem nenhum documento que o sistema consiga ler (nenhum, ou todos em erro);
 * perguntar de novo não adianta. `motivos` são os motivos de erro distintos dos documentos, para a tela explicar.
 */
export const SemDocumentosLegiveisResponseSchema = z.object({
  erro: z.literal("sem_documentos_legiveis"),
  mensagem: z.string(),
  motivos: z.array(MotivoErroSchema),
});
export type SemDocumentosLegiveisResponse = z.infer<typeof SemDocumentosLegiveisResponseSchema>;

/** Corpo de erro das demais respostas (400, 404, 429, 502). `problemas` só vem no 400. */
export const ErroPerguntaResponseSchema = z.object({
  erro: z.enum(["pergunta_invalida", "edital_nao_encontrado", "teto_diario_atingido", "provedor_indisponivel"]),
  mensagem: z.string(),
  problemas: z.array(z.string()).optional(),
});
export type ErroPerguntaResponse = z.infer<typeof ErroPerguntaResponseSchema>;

/**
 * Códigos de erro que o stream de perguntas manda ao cliente (`errorText` da parte `error` do stream de UI).
 * Sem detalhe do provedor: o motivo real fica só no log da API.
 */
export const ErroStreamSchema = z.enum(["teto_diario_atingido", "erro_provedor"]);
export type ErroStream = z.infer<typeof ErroStreamSchema>;

/** Nome da parte de dados do stream que traz a resposta final (`data-resposta`, o tipo da parte no stream de UI). */
export const PARTE_RESPOSTA = "data-resposta";

/**
 * 200 de `GET /editais/:id/prontidao`: o edital já pode ser perguntado. Os demais estados são os mesmos
 * da rota de perguntas: 409 (`EditalNaoProntoResponse`) e 422 (`SemDocumentosLegiveisResponse`).
 */
export const EditalProntoResponseSchema = z.object({ status: z.literal("pronto") });
export type EditalProntoResponse = z.infer<typeof EditalProntoResponseSchema>;
