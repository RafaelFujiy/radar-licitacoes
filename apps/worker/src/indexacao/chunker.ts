import { getEncoding } from "js-tiktoken";

/** Tokenizer do `text-embedding-3-small`: a contagem de tokens de cada chunk é exata. */
const codificador = getEncoding("cl100k_base");

export interface PaginaParaChunk {
  numero: number;
  texto: string;
}

export interface Chunk {
  pagina: number;
  /** Posição no documento, a partir de 0, contínua entre páginas. */
  ordem: number;
  conteudo: string;
  tokens: number;
}

export interface OpcoesChunker {
  /** Tamanho máximo de um chunk, em tokens. */
  alvoTokens: number;
  /** Quanto de um chunk se repete no próximo, em % do alvo (15 → 75 tokens para o alvo de 500). */
  sobreposicaoPercentual: number;
}

export const OPCOES_PADRAO: OpcoesChunker = { alvoTokens: 500, sobreposicaoPercentual: 15 };

/** Um corte no meio de um caractere de vários bytes gera U+FFFD ao decodificar. */
const CORTE_QUEBRADO = "�";

/**
 * Corta as páginas em janelas de até `alvoTokens` tokens, com passo `alvo - sobreposição`.
 * Função pura: um chunk nunca cruza página, página vazia ou só com espaço não gera chunk,
 * e a `ordem` é a mesma sempre que a entrada é a mesma (reindexar não muda nada).
 */
export function cortarEmChunks(paginas: PaginaParaChunk[], opcoes: OpcoesChunker = OPCOES_PADRAO): Chunk[] {
  const { alvoTokens } = opcoes;
  const sobreposicao = Math.floor((alvoTokens * opcoes.sobreposicaoPercentual) / 100);
  const passo = alvoTokens - sobreposicao;
  if (!Number.isInteger(alvoTokens) || alvoTokens < 1 || passo < 1) {
    throw new RangeError(`Chunk inválido: alvo ${alvoTokens} e sobreposição ${opcoes.sobreposicaoPercentual}%.`);
  }

  const chunks: Chunk[] = [];
  const ordenadas = [...paginas].sort((a, b) => a.numero - b.numero);
  for (const pagina of ordenadas) {
    if (pagina.texto.trim() === "") continue;
    const tokens = codificador.encode(pagina.texto);
    for (let inicio = 0; inicio < tokens.length; inicio += passo) {
      let fim = Math.min(inicio + alvoTokens, tokens.length);
      let conteudo = codificador.decode(tokens.slice(inicio, fim));
      // Corte no meio de um caractere: recua o fim até fechar o caractere (no máximo 3 tokens).
      for (let recuo = 0; fim < tokens.length && conteudo.endsWith(CORTE_QUEBRADO) && recuo < 3; recuo++) {
        fim -= 1;
        conteudo = codificador.decode(tokens.slice(inicio, fim));
      }
      const final = fim >= tokens.length;
      if (conteudo.trim() !== "") {
        chunks.push({ pagina: pagina.numero, ordem: chunks.length, conteudo, tokens: fim - inicio });
      }
      if (final) break; // a janela já chegou ao fim da página: outra seria só sobreposição
    }
  }
  return chunks;
}
