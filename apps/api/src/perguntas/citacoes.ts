import type { TrechoEncontrado } from "@radar/shared";

/** A resposta exata que o prompt manda dar quando os trechos não respondem. */
export const NAO_ENCONTREI = "não encontrei no edital";

export interface CitacaoExtraida {
  documentoId: string;
  pagina: number;
  chunkId: string;
  trecho: string;
}

export interface RespostaLimpa {
  /** Texto sem as citações de página inventadas; as válidas ficam normalizadas como `[p. N]` ou `[pp. N, M]`. */
  texto: string;
  /** Páginas citadas e válidas, sem repetir, na ordem em que aparecem no texto. */
  citacoes: CitacaoExtraida[];
}

/** `[p. 3]`, `[p.3]`, `[pp. 3-4]`, `[pp. 3, 5]`: o colchete inteiro, com a lista de páginas dentro. */
const CITACAO = /\[\s*pp?\.\s*(\d+(?:\s*(?:[-–—,;]|e)\s*\d+)*)\s*\]/gi;
/** Intervalo grande demais é erro do modelo, não citação: não vale expandir milhares de páginas. */
const MAX_INTERVALO = 20;

function paginasDe(lista: string): number[] {
  const paginas: number[] = [];
  for (const parte of lista.split(/\s*(?:,|;|\be\b)\s*/i)) {
    const [de, ate] = parte.split(/\s*[-–—]\s*/).map(Number);
    if (de === undefined || Number.isNaN(de)) continue;
    if (ate !== undefined && ate >= de && ate - de < MAX_INTERVALO) {
      for (let p = de; p <= ate; p += 1) paginas.push(p);
    } else {
      paginas.push(de);
      if (ate !== undefined && !Number.isNaN(ate)) paginas.push(ate);
    }
  }
  return paginas;
}

function semPontuacao(texto: string): string {
  return texto
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A resposta é só "não encontrei no edital" (com ou sem ponto final, maiúscula ou citação solta)? */
export function ehNaoEncontrei(texto: string): boolean {
  return semPontuacao(texto.replace(CITACAO, "")) === NAO_ENCONTREI;
}

/**
 * Confere as citações `[p. N]` da resposta contra os trechos que o modelo realmente recebeu:
 * - página que estava nos trechos: fica no texto e entra na lista (uma vez só, com o melhor trecho da página);
 * - página inventada: sai do texto e da lista; se o colchete ficar sem nenhuma página válida, ele some inteiro;
 * - "não encontrei no edital": nunca tem citação.
 */
export function limparCitacoes(texto: string, trechos: TrechoEncontrado[]): RespostaLimpa {
  if (ehNaoEncontrei(texto)) return { texto: NAO_ENCONTREI, citacoes: [] };

  // Os trechos chegam do mais relevante para o menos: o primeiro de cada página é o que representa a página.
  const porPagina = new Map<number, TrechoEncontrado>();
  for (const t of trechos) if (!porPagina.has(t.pagina)) porPagina.set(t.pagina, t);

  const citacoes = new Map<number, CitacaoExtraida>();
  const limpo = texto.replace(CITACAO, (_inteiro, lista: string) => {
    const validas = [...new Set(paginasDe(lista))].filter((p) => porPagina.has(p));
    for (const pagina of validas) {
      const trecho = porPagina.get(pagina);
      if (trecho && !citacoes.has(pagina))
        citacoes.set(pagina, {
          documentoId: trecho.documentoId,
          pagina,
          chunkId: trecho.chunkId,
          trecho: trecho.conteudo,
        });
    }
    if (validas.length === 0) return "";
    return validas.length === 1 ? `[p. ${validas[0]}]` : `[pp. ${validas.join(", ")}]`;
  });

  // A citação removida deixa espaço sobrando ("prazo de 15 dias . ") e, às vezes, a frase sem ponto.
  const texto2 = limpo
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
  return { texto: texto2, citacoes: [...citacoes.values()] };
}
