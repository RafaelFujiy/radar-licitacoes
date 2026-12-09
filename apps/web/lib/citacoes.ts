import type { Citacao } from "@radar/shared";

/** Um pedaço da resposta: texto comum, ou uma citação `[p. 3]` / `[pp. 3, 5]` com um link por página. */
export type Segmento =
  | { tipo: "texto"; texto: string }
  | { tipo: "citacao"; plural: boolean; paginas: { pagina: number; href: string | null }[] };

/** O formato que a api devolve depois de conferir as citações: `[p. 3]` ou `[pp. 3, 5]`. */
const CITACAO = /\[(pp?)\.\s*(\d+(?:\s*,\s*\d+)*)\]/g;

/** Endereço do PDF no proxy do web, já na página citada (`#page=N` é o que o leitor de PDF do navegador entende). */
export function hrefDaCitacao(documentoId: string, pagina: number): string {
  return `/api/documentos/${documentoId}/arquivo#page=${pagina}`;
}

/**
 * Quebra a resposta em texto e citações. Cada página citada vira um link para o PDF do documento de onde o
 * trecho veio; página sem citação conferida na lista (não deveria acontecer) fica sem link, só como texto.
 */
export function segmentarResposta(resposta: string, citacoes: Citacao[]): Segmento[] {
  const documentoDaPagina = new Map(citacoes.map((c) => [c.pagina, c.documentoId]));
  const segmentos: Segmento[] = [];
  let fim = 0;
  for (const m of resposta.matchAll(CITACAO)) {
    if (m.index > fim) segmentos.push({ tipo: "texto", texto: resposta.slice(fim, m.index) });
    const paginas = (m[2] ?? "").split(",").map((p) => {
      const pagina = Number(p.trim());
      const documentoId = documentoDaPagina.get(pagina);
      return { pagina, href: documentoId === undefined ? null : hrefDaCitacao(documentoId, pagina) };
    });
    segmentos.push({ tipo: "citacao", plural: m[1] === "pp", paginas });
    fim = m.index + m[0].length;
  }
  if (fim < resposta.length) segmentos.push({ tipo: "texto", texto: resposta.slice(fim) });
  return segmentos;
}
