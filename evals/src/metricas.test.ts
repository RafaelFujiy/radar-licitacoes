import { describe, expect, it } from "vitest";
import type { PerguntaEval } from "./dataset.js";
import { acertoPagina, acertoResposta, avaliar, LIMIAR_NOTA, normalizar, passouNoLimiar, resumir } from "./metricas.js";

const comResposta: PerguntaEval = {
  id: "q1",
  editalArquivo: "a.json",
  pergunta: "Qual o prazo de entrega?",
  respostaEsperada: "15 dias corridos",
  paginaEsperada: 12,
  fatosChave: ["15 dias", "corridos"],
  semResposta: false,
};
const semResposta: PerguntaEval = {
  ...comResposta,
  id: "q2",
  paginaEsperada: null,
  fatosChave: [],
  semResposta: true,
};

describe("normalizar", () => {
  it("tira acento, maiúscula e espaço repetido", () => {
    expect(normalizar("  Prazo   de\nENTREGA: Açaí ")).toBe("prazo de entrega: acai");
  });
});

describe("acertoResposta", () => {
  it("exige todos os fatos-chave, sem olhar acento nem maiúscula", () => {
    expect(acertoResposta("O prazo é de QUINZE dias  corridos [p. 12].", ["quinze dias", "corridos"])).toBe(true);
    expect(acertoResposta("Entrega em órgão público: 15 DIAS", ["15 dias", "orgao publico"])).toBe(true);
  });

  it("erra quando falta um fato-chave", () => {
    expect(acertoResposta("O prazo é de 15 dias.", ["15 dias", "corridos"])).toBe(false);
  });

  it("não conta como acerto quando não há fato-chave para conferir", () => {
    expect(acertoResposta("qualquer coisa", [])).toBe(false);
  });
});

describe("acertoPagina", () => {
  it("acerta quando a página esperada está entre as citadas", () => {
    expect(acertoPagina(12, [3, 12])).toBe(true);
  });
  it("erra quando não foi citada ou não há citação", () => {
    expect(acertoPagina(12, [3, 4])).toBe(false);
    expect(acertoPagina(12, [])).toBe(false);
  });
});

describe("avaliar", () => {
  it("pergunta com resposta: certa só se todos os fatos aparecem; a página é medida à parte", () => {
    const a = avaliar(comResposta, { resposta: "15 dias corridos [p. 7]", paginasCitadas: [7], recusou: false });
    expect(a).toMatchObject({ certa: true, acertoResposta: true, acertoPagina: false, recusaCorreta: null });
  });

  it("recusar uma pergunta que tinha resposta é erro", () => {
    const a = avaliar(comResposta, { resposta: "não encontrei no edital", paginasCitadas: [], recusou: true });
    expect(a.certa).toBe(false);
  });

  it("pergunta sem resposta: a recusa conta como acerto", () => {
    const a = avaliar(semResposta, { resposta: "não encontrei no edital", paginasCitadas: [], recusou: true });
    expect(a).toMatchObject({ certa: true, recusaCorreta: true, acertoResposta: null, acertoPagina: null });
  });

  it("pergunta sem resposta: inventar uma resposta é erro", () => {
    const a = avaliar(semResposta, { resposta: "É de 30 dias [p. 2]", paginasCitadas: [2], recusou: false });
    expect(a).toMatchObject({ certa: false, recusaCorreta: false });
  });
});

describe("resumir", () => {
  it("calcula a nota (recusa correta incluída) e as médias por pergunta", () => {
    const avaliacoes = [
      avaliar(comResposta, { resposta: "15 dias corridos", paginasCitadas: [12], recusou: false }),
      avaliar({ ...comResposta, id: "q3" }, { resposta: "10 dias", paginasCitadas: [1], recusou: false }),
      avaliar(semResposta, { resposta: "não encontrei no edital", paginasCitadas: [], recusou: true }),
      avaliar({ ...semResposta, id: "q4" }, { resposta: "inventei", paginasCitadas: [], recusou: false }),
    ];
    const medidas = [
      { custoMicrodolares: 1000, latenciaMs: 2000 },
      { custoMicrodolares: 3000, latenciaMs: 4000 },
      { custoMicrodolares: 500, latenciaMs: 1000 },
      { custoMicrodolares: 1500, latenciaMs: 1000 },
    ];
    expect(resumir(avaliacoes, medidas)).toEqual({
      perguntas: 4,
      certas: 2,
      nota: 0.5,
      acertoPagina: 0.5,
      recusaCorreta: 0.5,
      custoMedioMicrodolares: 1500,
      latenciaMediaMs: 2000,
    });
  });

  it("devolve nulo nas frações que não têm perguntas para medir", () => {
    const r = resumir(
      [avaliar(comResposta, { resposta: "15 dias corridos", paginasCitadas: [12], recusou: false })],
      [{ custoMicrodolares: 10, latenciaMs: 10 }],
    );
    expect(r.recusaCorreta).toBeNull();
  });

  it("sem perguntas a nota é zero", () => {
    expect(resumir([], []).nota).toBe(0);
  });
});

describe("limiar", () => {
  it("aprova a partir de 80% e reprova abaixo", () => {
    expect(LIMIAR_NOTA).toBe(0.8);
    expect(passouNoLimiar(8 / 10)).toBe(true);
    expect(passouNoLimiar(1)).toBe(true);
    expect(passouNoLimiar(7 / 10)).toBe(false);
  });
});
