/** Data em que os preços abaixo foram conferidos na página oficial de cada provedor. */
export const PRECOS_CONFERIDOS_EM = "2026-12-06";

export interface PrecoModelo {
  /** Micro-dólares por milhão de tokens de entrada (US$ 0,10/M = 100.000). */
  entradaPorMilhao: bigint;
  /** Micro-dólares por milhão de tokens de saída. */
  saidaPorMilhao: bigint;
}

export const MODELO_CHAT_ANTHROPIC = "claude-haiku-5-5";
export const MODELO_EMBEDDING = "text-embedding-3-small";
/** Dimensão dos vetores de `text-embedding-3-small`; a coluna do pgvector (card #17) usa o mesmo valor. */
export const DIMENSAO_EMBEDDING = 1536;

export const PRECOS: Readonly<Record<string, PrecoModelo>> = {
  [MODELO_CHAT_ANTHROPIC]: { entradaPorMilhao: 100_000n, saidaPorMilhao: 500_000n },
  [MODELO_EMBEDDING]: { entradaPorMilhao: 20_000n, saidaPorMilhao: 0n },
};

/** Provedores sem custo em dinheiro: o Ollama roda local e o falso só existe nos testes. */
export const PROVEDORES_GRATUITOS: ReadonlySet<string> = new Set(["ollama", "falso"]);
