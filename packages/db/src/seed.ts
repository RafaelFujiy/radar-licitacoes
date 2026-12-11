import type { PrismaClient } from "./generated/client.js";

const editaisFicticios = [
  {
    pncpId: "00000000000100-1-000001/2026",
    orgao: "Hospital Fictício Municipal de Exemplópolis",
    objeto: "Aquisição de instrumentais cirúrgicos em aço inoxidável (fictício)",
    modalidade: "Pregão Eletrônico",
    uf: "SP",
    valorEstimadoCentavos: 12_500_000n,
    dataPublicacao: new Date("2026-03-02T12:00:00Z"),
    dataAbertura: new Date("2026-03-16T13:00:00Z"),
    dataEncerramento: new Date("2026-03-30T17:30:00Z"),
    documento: { nome: "edital-001-2026.pdf", urlOrigem: "https://exemplo.invalid/editais/001-2026/edital.pdf" },
  },
  {
    pncpId: "00000000000100-1-000002/2026",
    orgao: "Secretaria de Saúde Fictícia do Estado de Teste",
    objeto: "Registro de preços para material de consumo hospitalar (fictício)",
    modalidade: "Pregão Eletrônico",
    uf: "MG",
    valorEstimadoCentavos: 48_900_050n,
    dataPublicacao: new Date("2026-03-09T12:00:00Z"),
    dataAbertura: new Date("2026-03-23T13:00:00Z"),
    dataEncerramento: new Date("2026-04-06T15:00:00Z"),
    documento: { nome: "edital-002-2026.pdf", urlOrigem: "https://exemplo.invalid/editais/002-2026/edital.pdf" },
  },
  {
    pncpId: "00000000000100-1-000003/2026",
    orgao: "Universidade Federal Fictícia",
    objeto: "Contratação de manutenção de autoclaves, valor sigiloso (fictício)",
    modalidade: "Dispensa de Licitação",
    uf: "RS",
    valorEstimadoCentavos: null,
    dataPublicacao: new Date("2026-03-11T12:00:00Z"),
    dataAbertura: null,
    dataEncerramento: null,
    documento: { nome: "termo-referencia-003-2026.pdf", urlOrigem: "https://exemplo.invalid/editais/003-2026/tr.pdf" },
  },
];

/** Grava 3 editais fictícios com 1 documento cada. Idempotente: roda quantas vezes quiser. */
export async function semear(db: PrismaClient): Promise<void> {
  for (const { documento, ...edital } of editaisFicticios) {
    const dados = { ...edital, portalOrigem: "PNCP", linkOrigem: `https://exemplo.invalid/pncp/${edital.pncpId}` };
    const { pncpId: _pncpId, ...atualizavel } = dados;
    const salvo = await db.edital.upsert({
      where: { pncpId: edital.pncpId },
      create: dados,
      update: atualizavel,
    });
    await db.documento.upsert({
      where: { editalId_urlOrigem: { editalId: salvo.id, urlOrigem: documento.urlOrigem } },
      create: { ...documento, editalId: salvo.id },
      update: { nome: documento.nome },
    });
  }
}
