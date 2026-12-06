import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { embedMany, generateText, streamText, type EmbeddingModel, type LanguageModel, type ModelMessage } from "ai";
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
/** Fim de uma resposta em streaming. `interrompida`: o cliente desistiu e `texto` é só o que já tinha sido gerado. */
export interface ResultadoStreamIa extends RespostaIa {
  interrompida: boolean;
  /** Falso quando a gravação em `uso_ia` falhou: o custo não está no banco e `custoMicrodolares` é só o calculado. */
  usoRegistrado: boolean;
}

/** Mesmo formato do `Logger` do worker: uma linha por evento, nível, mensagem e campos extras (nunca prompt nem chave). */
export type LogIa = (nivel: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) => void;
export interface RespostaStreamIa {
  /**
   * Os pedaços de texto, em ordem. Quem consome precisa iterar até o fim (ou parar o `for await`): é no fim da
   * iteração que o uso é gravado em `uso_ia`. Lança o erro do provedor se ele falhar no meio.
   */
  textos: AsyncIterable<string>;
  /** Resolve quando o stream acaba (ou é interrompido), já com o uso gravado. Nunca rejeita. */
  concluida: Promise<ResultadoStreamIa>;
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

/** Estimativa grosseira (4 caracteres por token) para quando o provedor não chegou a informar o uso. */
function estimarTokens(caracteres: number): number {
  return Math.ceil(caracteres / 4);
}

export interface OpcoesServico {
  db: BancoIa;
  /** Só o que a operação usa: o worker de indexação passa apenas o embedding. */
  modelos: Partial<Modelos>;
  tetoDiarioMicrodolares: number;
  /** Relógio injetável (testes de dia UTC). */
  agora?: () => Date;
  /** Onde avisar de falha ao gravar `uso_ia`. Sem ele, o aviso não sai em lugar nenhum. */
  log?: LogIa;
}

/**
 * Serviço de IA: toda chamada (1) confere o teto do dia, (2) chama o provedor,
 * (3) grava tokens reais e custo em `uso_ia`. Não loga chave nem texto de prompt.
 */
export function criarServicoIa(opcoes: OpcoesServico) {
  const { db, modelos, tetoDiarioMicrodolares } = opcoes;
  const agora = opcoes.agora ?? (() => new Date());
  const log: LogIa = opcoes.log ?? (() => undefined);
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

    /**
     * Resposta do chat em streaming. Mesmo teto de `responder`, conferido ANTES de abrir o stream (lança
     * `TetoDiarioAtingidoError` daqui). O uso real (tokens do provedor) é gravado no fim; se `sinal` abortar
     * no meio, grava o que foi gerado até ali, com os tokens estimados, porque o provedor não informa o uso
     * de uma chamada cortada.
     */
    async responderStream(entrada: {
      sistema: string;
      mensagens: ModelMessage[];
      sinal?: AbortSignal;
    }): Promise<RespostaStreamIa> {
      const chat = exigir(modelos.chat, "chat");
      await verificarTeto(db, agora(), tetoDiarioMicrodolares);
      const resultado = streamText({
        model: chat.modelo,
        system: entrada.sistema,
        messages: entrada.mensagens,
        ...(entrada.sinal ? { abortSignal: entrada.sinal } : {}),
      });

      let concluir!: (r: ResultadoStreamIa) => void;
      const concluida = new Promise<ResultadoStreamIa>((resolve) => {
        concluir = resolve;
      });

      async function* textos(): AsyncGenerator<string> {
        let texto = "";
        let usoReal: { entrada: number; saida: number } | undefined;
        let interrompida = false;
        let falha: unknown;
        try {
          for await (const parte of resultado.stream) {
            if (parte.type === "text-delta") {
              texto += parte.text;
              yield parte.text;
            } else if (parte.type === "finish") {
              usoReal = { entrada: parte.totalUsage.inputTokens ?? 0, saida: parte.totalUsage.outputTokens ?? 0 };
            } else if (parte.type === "abort") {
              interrompida = true;
            } else if (parte.type === "error") {
              throw parte.error;
            }
          }
        } catch (erro) {
          // Abortar derruba o stream com um AbortError: é desistência do cliente, não falha do provedor.
          if (entrada.sinal?.aborted) interrompida = true;
          else falha = erro;
        } finally {
          // `finally` também roda quando o consumidor para de iterar (cliente que desconectou).
          interrompida ||= entrada.sinal?.aborted === true || usoReal === undefined;
          const tokensEntrada =
            usoReal?.entrada ?? estimarTokens(entrada.sistema.length + JSON.stringify(entrada.mensagens).length);
          const tokensSaida = usoReal?.saida ?? estimarTokens(texto.length);
          // Falha do provedor sem nenhum texto: nada foi cobrado, não há o que registrar.
          let custoMicrodolares = 0n;
          let usoRegistrado = true;
          if (falha === undefined || texto !== "") {
            try {
              custoMicrodolares = await registrar("resposta", chat, tokensEntrada, tokensSaida, agora());
            } catch (erro) {
              // A resposta já foi entregue: não quebra o stream, mas o custo perdido não pode sumir em silêncio.
              usoRegistrado = false;
              custoMicrodolares = calcularCusto({
                provedor: chat.provedor,
                modelo: chat.nome,
                tokensEntrada,
                tokensSaida,
              });
              log("error", "falha ao gravar uso_ia", {
                tipo: erro instanceof Error ? erro.name : typeof erro,
                operacao: "resposta",
                provedor: chat.provedor,
                modelo: chat.nome,
              });
            }
          }
          concluir({
            texto,
            tokensEntrada,
            tokensSaida,
            custoMicrodolares,
            interrompida: interrompida && !falha,
            usoRegistrado,
          });
        }
        if (falha !== undefined)
          throw falha instanceof Error ? falha : new Error("Falha desconhecida do provedor.", { cause: falha });
      }

      return { textos: textos(), concluida };
    },
  };
}

export type ServicoIa = ReturnType<typeof criarServicoIa>;
