import { describe, expect, it } from "vitest";
import type { PerguntaEval } from "./dataset.js";
import { montarRelatorio, mudancas } from "./relatorio.js";
import type { PerguntaResultado, ResultadoEval } from "./resultado.js";

const pergunta = (id: string, certa: boolean): PerguntaResultado => ({
  id,
  certa,
  acertoResposta: certa,
  acertoPagina: certa,
  recusaCorreta: null,
  resposta: certa ? "ok [p. 1]" : "errei",
  citacoes: certa ? [{ documento: "edital.pdf", pagina: 1 }] : [],
  custoMicrodolares: 1000,
  latenciaMs: 2000,
});

const resultado = (certas: boolean[], extra: Partial<ResultadoEval> = {}): ResultadoEval => ({
  geradoEm: "2026-12-06T12:00:00.000Z",
  promptVersao: "v1",
  modeloChat: "claude-haiku-5-5",
  modeloEmbedding: "text-embedding-3-small",
  resumo: {
    perguntas: certas.length,
    certas: certas.filter(Boolean).length,
    nota: certas.filter(Boolean).length / certas.length,
    acertoPagina: 1,
    recusaCorreta: null,
    custoMedioMicrodolares: 1000,
    latenciaMediaMs: 2000,
  },
  custoIndexacaoMicrodolares: 400,
  perguntas: certas.map((c, i) => pergunta(`q${i + 1}`, c)),
  ...extra,
});

const dataset: PerguntaEval[] = [1, 2].map((i) => ({
  id: `q${i}`,
  editalArquivo: "a.json",
  pergunta: `Pergunta ${i}?`,
  respostaEsperada: "esperada",
  documentoEsperado: "edital.pdf",
  paginaEsperada: 1,
  fatosChave: ["esperada"],
  semResposta: false,
}));

describe("mudancas", () => {
  it("lista só as perguntas cujo resultado mudou, as novas e as removidas", () => {
    const antes = resultado([true, false]);
    const agora = resultado([false, false, true]);
    expect(mudancas(agora, antes)).toEqual([
      { id: "q1", antes: true, agora: false },
      { id: "q3", antes: null, agora: true },
    ]);
  });

  it("sem rodada anterior não há mudança", () => {
    expect(mudancas(resultado([true]), null)).toEqual([]);
  });
});

describe("montarRelatorio", () => {
  it("reprova abaixo do limiar, mostra a nota por pergunta e detalha as erradas", () => {
    const md = montarRelatorio({ resultado: resultado([true, false]), anterior: null, dataset, limiar: 0.8 });
    expect(md).toContain("❌ Reprovado");
    expect(md).toContain("50.0%");
    expect(md).toContain("| `q1` | ✅");
    expect(md).toContain("### `q2`");
    expect(md).toContain("**Esperado em:** edital.pdf, p. 1");
    expect(md).toContain("**Citado:** nenhuma citação");
    expect(md).toContain("Sem `ultimo.json`");
  });

  it("aprova no limiar e mostra a diferença para o anterior", () => {
    const anterior = resultado([true, false, true, true, false]);
    const agora = resultado([true, true, true, true, false]);
    const md = montarRelatorio({ resultado: agora, anterior, dataset, limiar: 0.8 });
    expect(md).toContain("✅ Aprovado");
    expect(md).toContain("+20.0 pp");
    expect(md).toContain("`q2`: ❌ → ✅");
  });
});
