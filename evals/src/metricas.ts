import type { PerguntaEval } from "./dataset.js";

/** Sem acento, sem maiúsculas e com os espaços (e quebras de linha) reduzidos a um só. */
export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Todos os fatos-chave aparecem na resposta? Sem fato nenhum não há o que conferir: não conta como acerto. */
export function acertoResposta(resposta: string, fatosChave: string[]): boolean {
  if (fatosChave.length === 0) return false;
  const alvo = normalizar(resposta);
  return fatosChave.every((fato) => alvo.includes(normalizar(fato)));
}

/** Uma página de um documento (a numeração recomeça em cada documento, então o par é que identifica o lugar). */
export interface LocalNoEdital {
  documento: string;
  pagina: number;
}

/** Algum par documento+página citado bate com o par esperado? Página certa em outro documento é erro. */
export function acertoPagina(esperado: LocalNoEdital, citados: LocalNoEdital[]): boolean {
  return citados.some((c) => c.documento === esperado.documento && c.pagina === esperado.pagina);
}

/** O que a rota devolveu para uma pergunta, já reduzido ao que a nota usa. */
export interface SaidaDaRota {
  resposta: string;
  citacoes: LocalNoEdital[];
  /** A rota seguiu o caminho de "não encontrei no edital" (`ehNaoEncontrei` sobre a resposta já limpa). */
  recusou: boolean;
}

export interface Avaliacao {
  id: string;
  /** Pergunta com resposta: todos os fatos-chave apareceram. `null` na pergunta sem resposta. */
  acertoResposta: boolean | null;
  /** Pergunta com resposta: o par documento+página esperado foi citado. `null` na pergunta sem resposta. */
  acertoPagina: boolean | null;
  /** Pergunta sem resposta: a IA recusou. `null` nas demais. */
  recusaCorreta: boolean | null;
  /** Conta para a nota: acerto da resposta, ou recusa correta na pergunta sem resposta. */
  certa: boolean;
}

export function avaliar(pergunta: PerguntaEval, saida: SaidaDaRota): Avaliacao {
  if (pergunta.semResposta) {
    return {
      id: pergunta.id,
      acertoResposta: null,
      acertoPagina: null,
      recusaCorreta: saida.recusou,
      certa: saida.recusou,
    };
  }
  const resposta = acertoResposta(saida.resposta, pergunta.fatosChave);
  return {
    id: pergunta.id,
    acertoResposta: resposta,
    acertoPagina:
      pergunta.paginaEsperada === null || pergunta.documentoEsperado === null
        ? null
        : acertoPagina({ documento: pergunta.documentoEsperado, pagina: pergunta.paginaEsperada }, saida.citacoes),
    recusaCorreta: null,
    certa: resposta,
  };
}

export interface Medida {
  custoMicrodolares: number;
  latenciaMs: number;
}

export interface Resumo {
  perguntas: number;
  certas: number;
  /** Fração de perguntas certas (0 a 1). A recusa correta conta como acerto. */
  nota: number;
  /** Fração de acertos de página entre as perguntas com resposta; `null` se não houver nenhuma. */
  acertoPagina: number | null;
  /** Fração de recusas corretas entre as perguntas sem resposta; `null` se não houver nenhuma. */
  recusaCorreta: number | null;
  custoMedioMicrodolares: number;
  latenciaMediaMs: number;
}

const fracao = (itens: (boolean | null)[]): number | null => {
  const validos = itens.filter((i): i is boolean => i !== null);
  return validos.length === 0 ? null : validos.filter(Boolean).length / validos.length;
};

const media = (valores: number[]): number =>
  valores.length === 0 ? 0 : valores.reduce((soma, v) => soma + v, 0) / valores.length;

/** Nota, acerto de página, recusa e as médias de custo e latência por pergunta. */
export function resumir(avaliacoes: Avaliacao[], medidas: Medida[]): Resumo {
  const certas = avaliacoes.filter((a) => a.certa).length;
  return {
    perguntas: avaliacoes.length,
    certas,
    nota: avaliacoes.length === 0 ? 0 : certas / avaliacoes.length,
    acertoPagina: fracao(avaliacoes.map((a) => a.acertoPagina)),
    recusaCorreta: fracao(avaliacoes.map((a) => a.recusaCorreta)),
    custoMedioMicrodolares: Math.round(media(medidas.map((m) => m.custoMicrodolares))),
    latenciaMediaMs: Math.round(media(medidas.map((m) => m.latenciaMs))),
  };
}

/** Limiar de aprovação (decisão do arquiteto): 80% das perguntas certas. */
export const LIMIAR_NOTA = 0.8;

export const passouNoLimiar = (nota: number, limiar: number = LIMIAR_NOTA): boolean => nota >= limiar;
