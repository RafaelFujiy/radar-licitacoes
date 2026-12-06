import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { embedMany, generateText, type EmbeddingModel, type LanguageModel, type ModelMessage } from "ai";
import type { PrismaClient } from "@radar/db";
import { ConfigError } from "@radar/shared";
import type { IaConfig } from "./config.js";
import { calcularCusto } from "./custo.js";
import { DIMENSAO_EMBEDDING, MODELO_CHAT_ANTHROPIC, MODELO_EMBEDDING } from "./precos.js";
import { verificarTeto } from "./teto.js";

/** Um modelo mais o que precisamos saber para precificar e registrar o uso. */
export interface ModeloChat {
  modelo: LanguageModel;
  provedor: string;
  nome: string;
}
export interface ModeloEmbedding {
  modelo: EmbeddingModel;
  provedor: string;
  nome: string;
}
export interface Modelos {
  chat: ModeloChat;
  embedding: ModeloEmbedding;
}

/** O que o serviço usa do banco: somar (teto) e gravar o uso. */
export type BancoIa = Pick<PrismaClient, "usoIa">;

export interface RespostaIa {
  texto: string;
  tokensEntrada: number;
  tokensSaida: number;
  custoMicrodolares: bigint;
}
export interface EmbeddingsIa {
  vetores: number[][];
  tokens: number;
  custoMicrodolares: bigint;
}

export class DimensaoInvalidaError extends Error {
  readonly code = "DIMENSAO_INVALIDA";
  constructor(recebida: number) {
    super(`Embedding com ${recebida} dimensões; o esperado é ${DIMENSAO_EMBEDDING}.`);
    this.name = "DimensaoInvalidaError";
  }
}

/**
 * Embedding: SEMPRE o da OpenAI (mesmo espaço vetorial em todos os ambientes, ADR 0004).
 * Exige `OPENAI_API_KEY` só aqui, quando o modelo é pedido: quem só indexa não precisa da chave do chat.
 */
export function criarModeloEmbedding(config: IaConfig): ModeloEmbedding {
  if (config.IA_PROVEDOR === "falso") {
    throw new Error('IA_PROVEDOR=falso: injete os modelos de "@radar/ai/testing" em criarServicoIa.');
  }
  if (!config.OPENAI_API_KEY) throw new ConfigError(["OPENAI_API_KEY: obrigatória para gerar embeddings"]);
  const openai = createOpenAI({ apiKey: config.OPENAI_API_KEY });
  return { modelo: openai.embedding(MODELO_EMBEDDING), provedor: "openai", nome: MODELO_EMBEDDING };
}

/**
 * Chat conforme `IA_PROVEDOR`. O Ollama é acessado pelo endpoint OpenAI-compatível dele (sem chave);
 * o Anthropic exige `ANTHROPIC_API_KEY`, conferida só aqui.
 */
export function criarModeloChat(config: IaConfig): ModeloChat {
  if (config.IA_PROVEDOR === "falso") {
    throw new Error('IA_PROVEDOR=falso: injete os modelos de "@radar/ai/testing" em criarServicoIa.');
  }
  if (config.IA_PROVEDOR === "ollama") {
    // O Ollama ignora a chave, mas o SDK exige alguma.
    const ollama = createOpenAI({ baseURL: config.OLLAMA_URL, apiKey: "ollama", name: "ollama" });
    return { modelo: ollama.chat(config.OLLAMA_MODELO), provedor: "ollama", nome: config.OLLAMA_MODELO };
  }
  if (!config.ANTHROPIC_API_KEY) {
    throw new ConfigError(["ANTHROPIC_API_KEY: obrigatória quando IA_PROVEDOR=anthropic"]);
  }
  const anthropic = createAnthropic({ apiKey: config.ANTHROPIC_API_KEY });
  return { modelo: anthropic(MODELO_CHAT_ANTHROPIC), provedor: "anthropic", nome: MODELO_CHAT_ANTHROPIC };
}

/** Os dois modelos juntos (para quem usa chat e embedding, como a API). Falha se faltar qualquer chave. */
export function criarModelos(config: IaConfig): Modelos {
  return { embedding: criarModeloEmbedding(config), chat: criarModeloChat(config) };
}

export interface OpcoesServico {
  db: BancoIa;
  /** Só o que a operação usa: o worker de indexação passa apenas o embedding. */
  modelos: Partial<Modelos>;
  tetoDiarioMicrodolares: number;
  /** Relógio injetável (testes de dia UTC). */
  agora?: () => Date;
}

/**
 * Serviço de IA: toda chamada (1) confere o teto do dia, (2) chama o provedor,
 * (3) grava tokens reais e custo em `uso_ia`. Não loga chave nem texto de prompt.
 */
export function criarServicoIa(opcoes: OpcoesServico) {
  const { db, modelos, tetoDiarioMicrodolares } = opcoes;
  const agora = opcoes.agora ?? (() => new Date());
  const exigir = <T>(modelo: T | undefined, nome: string): T => {
    if (!modelo) throw new Error(`Serviço de IA criado sem o modelo de ${nome}.`);
    return modelo;
  };

  async function registrar(
    operacao: "embedding" | "resposta",
    modelo: { provedor: string; nome: string },
    tokensEntrada: number,
    tokensSaida: number,
    momento: Date,
  ): Promise<bigint> {
    const custoMicrodolares = calcularCusto({
      provedor: modelo.provedor,
      modelo: modelo.nome,
      tokensEntrada,
      tokensSaida,
    });
    await db.usoIa.create({
      data: {
        criadoEm: momento,
        operacao,
        provedor: modelo.provedor,
        modelo: modelo.nome,
        tokensEntrada,
        tokensSaida,
        custoMicrodolares,
      },
    });
    return custoMicrodolares;
  }

  return {
    /** Vetores de 1536 dimensões, na ordem dos textos. */
    async gerarEmbeddings(textos: string[]): Promise<EmbeddingsIa> {
      if (textos.length === 0) return { vetores: [], tokens: 0, custoMicrodolares: 0n };
      const embedding = exigir(modelos.embedding, "embedding");
      await verificarTeto(db, agora(), tetoDiarioMicrodolares);
      const { embeddings, usage } = await embedMany({ model: embedding.modelo, values: textos });
      for (const vetor of embeddings) {
        if (vetor.length !== DIMENSAO_EMBEDDING) throw new DimensaoInvalidaError(vetor.length);
      }
      const custoMicrodolares = await registrar("embedding", embedding, usage.tokens, 0, agora());
      return { vetores: embeddings, tokens: usage.tokens, custoMicrodolares };
    },

    /** Resposta do chat (Haiku 5.5, ou o modelo local com IA_PROVEDOR=ollama). */
    async responder(entrada: { sistema: string; mensagens: ModelMessage[] }): Promise<RespostaIa> {
      const chat = exigir(modelos.chat, "chat");
      await verificarTeto(db, agora(), tetoDiarioMicrodolares);
      const resultado = await generateText({
        model: chat.modelo,
        system: entrada.sistema,
        messages: entrada.mensagens,
      });
      const tokensEntrada = resultado.usage.inputTokens ?? 0;
      const tokensSaida = resultado.usage.outputTokens ?? 0;
      const custoMicrodolares = await registrar("resposta", chat, tokensEntrada, tokensSaida, agora());
      return { texto: resultado.text, tokensEntrada, tokensSaida, custoMicrodolares };
    },
  };
}

export type ServicoIa = ReturnType<typeof criarServicoIa>;
