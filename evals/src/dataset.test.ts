import { describe, expect, it } from "vitest";
import { conferirContraEditais, DatasetInvalidoError, lerDataset } from "./dataset.js";
import type { EditalExportado } from "./edital.js";

const valida = {
  id: "prazo-entrega",
  editalArquivo: "edital-a.json",
  pergunta: "Qual o prazo de entrega?",
  respostaEsperada: "15 dias corridos",
  documentoEsperado: "edital.pdf",
  paginaEsperada: 12,
  fatosChave: ["15 dias"],
  semResposta: false,
};
const sem = {
  ...valida,
  id: "sem-resposta",
  documentoEsperado: null,
  paginaEsperada: null,
  fatosChave: [],
  semResposta: true,
};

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

  it("recusa pergunta com resposta sem documento esperado", () => {
    expect(() => lerDataset([{ ...valida, documentoEsperado: null }])).toThrow(/informe o documento/);
  });

  it("recusa pergunta sem resposta que traz documento", () => {
    expect(() => lerDataset([{ ...sem, documentoEsperado: "edital.pdf" }])).toThrow(/não tem documento/);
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

describe("conferirContraEditais", () => {
  const edital: EditalExportado = {
    id: "e",
    orgao: "Órgão",
    objeto: "Objeto",
    documentos: [
      { nome: "edital.pdf", paginas: [1, 2, 3].map((numero) => ({ numero, texto: "x" })) },
      { nome: "anexo.pdf", paginas: [{ numero: 1, texto: "y" }] },
    ],
  };
  const editais = new Map([["edital-a.json", edital]]);

  it("aceita documento existente com página dentro do total", () => {
    expect(() => conferirContraEditais(lerDataset([{ ...valida, paginaEsperada: 3 }]), editais)).not.toThrow();
  });

  it("recusa documento que não existe no edital, listando os que existem", () => {
    const dataset = lerDataset([{ ...valida, documentoEsperado: "outro.pdf" }]);
    expect(() => conferirContraEditais(dataset, editais)).toThrow(
      /"outro\.pdf" não existe.*"edital\.pdf", "anexo\.pdf"/s,
    );
  });

  it("recusa página maior que o total de páginas do documento", () => {
    const dataset = lerDataset([{ ...valida, documentoEsperado: "anexo.pdf", paginaEsperada: 2 }]);
    expect(() => conferirContraEditais(dataset, editais)).toThrow(/fora do documento "anexo\.pdf" \(tem 1 páginas\)/);
  });

  it("não confere pergunta sem resposta", () => {
    expect(() => conferirContraEditais(lerDataset([sem]), editais)).not.toThrow();
  });
});
