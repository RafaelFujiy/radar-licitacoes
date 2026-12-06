import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";
import { DIMENSAO_EMBEDDING } from "./precos.js";
import type { Modelos } from "./servico.js";

export interface OpcoesFalso {
  /** Provedor e modelo informados ao serviço (definem o preço). Padrão: "falso", que custa 0. */
  provedor?: string;
  nome?: string;
  textoResposta?: string;
  tokensEntrada?: number;
  tokensSaida?: number;
  /** Tokens que o embedding falso informa por chamada. */
  tokensEmbedding?: number;
}

/** Vetor determinístico de 1536 dimensões derivado do texto (hash simples). Nunca usa rede. */
export function vetorFalso(texto: string): number[] {
  let semente = 2166136261;
  for (const c of texto) semente = Math.imul(semente ^ c.charCodeAt(0), 16777619) >>> 0;
  return Array.from({ length: DIMENSAO_EMBEDDING }, (_, i) => {
    semente = (Math.imul(semente, 1664525) + 1013904223 + i) >>> 0;
    return semente / 0xffffffff - 0.5;
  });
}

/** Modelos falsos do próprio AI SDK, com resposta e `usage` informados. */
export function criarModelosFalsos(opcoes: OpcoesFalso = {}) {
  const provedor = opcoes.provedor ?? "falso";
  const nome = opcoes.nome ?? "falso";
  const chat = new MockLanguageModelV4({
    modelId: nome,
    doGenerate: () => {
      const entrada = opcoes.tokensEntrada ?? 10;
      const saida = opcoes.tokensSaida ?? 20;
      return Promise.resolve({
        content: [{ type: "text" as const, text: opcoes.textoResposta ?? "resposta falsa" }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: entrada, noCache: entrada, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: saida, text: saida, reasoning: undefined },
        },
        warnings: [],
      });
    },
  });
  const embedding = new MockEmbeddingModelV4({
    modelId: nome,
    maxEmbeddingsPerCall: 100,
    doEmbed: ({ values }) =>
      Promise.resolve({
        embeddings: values.map(vetorFalso),
        usage: { tokens: opcoes.tokensEmbedding ?? values.length },
        warnings: [],
      }),
  });
  const modelos: Modelos = {
    chat: { modelo: chat, provedor, nome },
    embedding: { modelo: embedding, provedor, nome },
  };
  return { modelos, chat, embedding };
}
