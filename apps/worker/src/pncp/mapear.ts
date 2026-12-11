import type { Contratacao } from "./schemas.js";

/** Formato da tabela `editais` (packages/db/prisma/schema.prisma) sem os campos que o banco preenche. */
export interface NovoEdital {
  pncpId: string;
  portalOrigem: string;
  linkOrigem: string;
  orgao: string;
  objeto: string;
  modalidade: string;
  uf: string;
  valorEstimadoCentavos: bigint | null;
  dataPublicacao: Date;
  dataAbertura: Date | null;
  dataEncerramento: Date | null;
}

/**
 * O PNCP manda datas sem fuso ("2026-12-03T04:00:05"). Tratamos como horário de Brasília
 * (UTC-3, sem horário de verão desde 2019) e guardamos em UTC (regra 7 do como-trabalhar).
 */
export function paraUtc(dataLocal: string): Date {
  const data = new Date(`${dataLocal}-03:00`);
  if (Number.isNaN(data.getTime())) throw new RangeError(`Data inválida do PNCP: ${dataLocal}`);
  return data;
}

/** Reais (number) para centavos inteiros, sem erro de ponto flutuante (ex.: 0.29 * 100). */
export function reaisParaCentavos(reais: number): bigint {
  return BigInt(Math.round(reais * 100));
}

/**
 * Portal de origem = `usuarioNome`: o sistema que publicou a compra no PNCP (ex.: "Compras.gov.br").
 * `linkSistemaOrigem` é só a URL da compra nesse sistema. Sem `usuarioNome`, usa o host do link.
 */
export function portalDeOrigem(c: Contratacao): string {
  if (c.usuarioNome) return c.usuarioNome;
  const link = c.linkSistemaOrigem ?? c.linkProcessoEletronico;
  if (link) {
    try {
      return new URL(link).hostname;
    } catch {
      // link malformado: cai no padrão abaixo
    }
  }
  return "PNCP";
}

/** Página do edital no portal do PNCP, usada quando o órgão não informou link de origem. */
function linkNoPncp(c: Contratacao): string {
  return `https://pncp.gov.br/app/editais/${c.orgaoEntidade.cnpj}/${c.anoCompra}/${c.sequencialCompra}`;
}

export function contratacaoParaEdital(c: Contratacao): NovoEdital {
  return {
    pncpId: c.numeroControlePNCP,
    portalOrigem: portalDeOrigem(c),
    linkOrigem: c.linkSistemaOrigem ?? c.linkProcessoEletronico ?? linkNoPncp(c),
    orgao: c.orgaoEntidade.razaoSocial,
    objeto: c.objetoCompra,
    modalidade: c.modalidadeNome,
    uf: c.unidadeOrgao.ufSigla.toUpperCase(),
    valorEstimadoCentavos: c.valorTotalEstimado == null ? null : reaisParaCentavos(c.valorTotalEstimado),
    dataPublicacao: paraUtc(c.dataPublicacaoPncp),
    dataAbertura: c.dataAberturaProposta ? paraUtc(c.dataAberturaProposta) : null,
    dataEncerramento: c.dataEncerramentoProposta ? paraUtc(c.dataEncerramentoProposta) : null,
  };
}
