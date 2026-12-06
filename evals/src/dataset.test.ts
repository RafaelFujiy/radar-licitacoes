import { describe, expect, it } from "vitest";
import { DatasetInvalidoError, lerDataset } from "./dataset.js";

const valida = {
  id: "prazo-entrega",
  editalArquivo: "edital-a.json",
  pergunta: "Qual o prazo de entrega?",
  respostaEsperada: "15 dias corridos",
  paginaEsperada: 12,
  fatosChave: ["15 dias"],
  semResposta: false,
};
const sem = { ...valida, id: "sem-resposta", paginaEsperada: null, fatosChave: [], semResposta: true };

describe("lerDataset", () => {
  it("aceita pergunta com resposta e pergunta sem resposta", () => {
    expect(lerDataset([valida, sem])).toHaveLength(2);
  });

  it("recusa o arquivo-modelo, com uma mensagem que manda substituir", () => {
    const exemplo = { ...valida, id: "SUBSTITUIR-exemplo", pergunta: "SUBSTITUIR: sua pergunta" };
    expect(() => lerDataset([exemplo])).toThrow(/entrada de exemplo.*SUBSTITUIR-exemplo/s);
    expect(() => lerDataset([valida, exemplo])).toThrow(DatasetInvalidoError);
  });

  it("recusa pergunta com resposta sem página nem fato-chave", () => {
    expect(() => lerDataset([{ ...valida, paginaEsperada: null }])).toThrow(/informe a página/);
    expect(() => lerDataset([{ ...valida, fatosChave: [] }])).toThrow(/fato-chave/);
  });

  it("recusa pergunta sem resposta que traz página", () => {
    expect(() => lerDataset([{ ...sem, paginaEsperada: 3 }])).toThrow(/não tem página/);
  });

  it("recusa id repetido, arquivo com caminho e dataset vazio", () => {
    expect(() => lerDataset([valida, valida])).toThrow(/id repetido/);
    expect(() => lerDataset([{ ...valida, editalArquivo: "../x.json" }])).toThrow(/editalArquivo/);
    expect(() => lerDataset([])).toThrow(DatasetInvalidoError);
  });
});
