import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contratacaoParaEdital, reaisParaCentavos } from "./mapear.js";
import { PaginaContratacoesSchema, type Contratacao } from "./schemas.js";

const pagina = PaginaContratacoesSchema.parse(
  JSON.parse(readFileSync(new URL("./__fixtures__/contratacoes.json", import.meta.url), "utf8")),
);
const base = pagina.data[0] as Contratacao;

describe("contratacaoParaEdital", () => {
  it("converte uma contratação real para o formato de editais", () => {
    const edital = contratacaoParaEdital(base);
    expect(edital).toMatchObject({
      pncpId: "00394429000100-1-003254/2026",
      portalOrigem: "Compras.gov.br",
      orgao: "COMANDO DA AERONAUTICA",
      modalidade: "Pregão - Eletrônico",
      uf: "SP",
      valorEstimadoCentavos: 140_908_882n,
    });
    expect(edital.linkOrigem).toContain("cnetmobile.estaleiro.serpro.gov.br");
  });

  it("guarda as datas em UTC, tratando o horário do PNCP como Brasília", () => {
    const edital = contratacaoParaEdital(base);
    expect(edital.dataPublicacao.toISOString()).toBe("2026-12-03T07:00:05.000Z");
    expect(edital.dataAbertura?.toISOString()).toBe("2026-12-03T11:00:00.000Z");
    expect(edital.dataEncerramento?.toISOString()).toBe("2026-12-16T12:00:00.000Z");
  });

  it("deixa valor, abertura e encerramento nulos quando o órgão não informa", () => {
    const edital = contratacaoParaEdital({
      ...base,
      valorTotalEstimado: null,
      dataAberturaProposta: null,
      dataEncerramentoProposta: null,
    });
    expect(edital.valorEstimadoCentavos).toBeNull();
    expect(edital.dataAbertura).toBeNull();
    expect(edital.dataEncerramento).toBeNull();
  });

  it("usa o host do link como portal quando falta o nome do sistema", () => {
    const edital = contratacaoParaEdital({
      ...base,
      usuarioNome: null,
      linkSistemaOrigem: "https://www.bll.org.br/compra/1",
    });
    expect(edital.portalOrigem).toBe("www.bll.org.br");
  });

  it("monta o link do PNCP quando o órgão não informa link de origem", () => {
    const edital = contratacaoParaEdital({
      ...base,
      linkSistemaOrigem: null,
      linkProcessoEletronico: null,
    });
    expect(edital.linkOrigem).toBe("https://pncp.gov.br/app/editais/00394429000100/2026/3254");
  });
});

describe("reaisParaCentavos", () => {
  it("não perde centavo por ponto flutuante", () => {
    expect(reaisParaCentavos(0.29)).toBe(29n);
    expect(reaisParaCentavos(1409088.82)).toBe(140_908_882n);
    expect(reaisParaCentavos(0)).toBe(0n);
  });
});
