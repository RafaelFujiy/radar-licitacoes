import { describe, expect, it } from "vitest";
import { hrefDaCitacao, segmentarResposta } from "./citacoes";

const DOC_A = "019b0000-0000-7000-8000-00000000000a";
const DOC_B = "019b0000-0000-7000-8000-00000000000b";
const citacoes = [
  { documentoId: DOC_A, pagina: 12, trecho: "t" },
  { documentoId: DOC_B, pagina: 3, trecho: "t" },
];

describe("segmentarResposta", () => {
  it("transforma [p. 12] em link para o PDF do documento, na página citada", () => {
    expect(segmentarResposta("O prazo é de dez dias [p. 12].", citacoes)).toEqual([
      { tipo: "texto", texto: "O prazo é de dez dias " },
      { tipo: "citacao", plural: false, paginas: [{ pagina: 12, href: `/api/documentos/${DOC_A}/arquivo#page=12` }] },
      { tipo: "texto", texto: "." },
    ]);
  });

  it("[pp. 3, 12] vira um link por página, cada um com o seu documento", () => {
    const segmentos = segmentarResposta("Veja [pp. 3, 12].", citacoes);
    expect(segmentos[1]).toEqual({
      tipo: "citacao",
      plural: true,
      paginas: [
        { pagina: 3, href: hrefDaCitacao(DOC_B, 3) },
        { pagina: 12, href: hrefDaCitacao(DOC_A, 12) },
      ],
    });
  });

  it("deixa sem link a página que não está na lista de citações", () => {
    const segmentos = segmentarResposta("Veja [p. 99].", citacoes);
    expect(segmentos[1]).toEqual({ tipo: "citacao", plural: false, paginas: [{ pagina: 99, href: null }] });
  });

  it("texto sem citação volta inteiro, e citações coladas não perdem o texto entre elas", () => {
    expect(segmentarResposta("sem citação", citacoes)).toEqual([{ tipo: "texto", texto: "sem citação" }]);
    expect(segmentarResposta("[p. 3][p. 12]", citacoes).map((s) => s.tipo)).toEqual(["citacao", "citacao"]);
    expect(segmentarResposta("", citacoes)).toEqual([]);
  });

  it("não confunde outros colchetes com citação", () => {
    expect(segmentarResposta("Item [a] e [p. x].", citacoes)).toEqual([{ tipo: "texto", texto: "Item [a] e [p. x]." }]);
  });
});
