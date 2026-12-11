import { z } from "zod";

/**
 * Schemas das respostas da API de consultas do PNCP.
 * Nomes de campos conferidos no Swagger (https://pncp.gov.br/api/consulta/v3/api-docs,
 * schema `RecuperarCompraPublicacaoDTO`) e numa chamada real. A API manda `null` em campos
 * vazios, por isso `.nullish()`. Campos extras são ignorados (z.object não é estrito).
 */

const OrgaoEntidadeSchema = z.object({
  cnpj: z.string(),
  razaoSocial: z.string(),
});

const UnidadeOrgaoSchema = z.object({
  ufSigla: z.string().length(2),
  municipioNome: z.string().nullish(),
});

export const ContratacaoSchema = z.object({
  numeroControlePNCP: z.string().min(1),
  anoCompra: z.number().int(),
  sequencialCompra: z.number().int(),
  objetoCompra: z.string(),
  modalidadeId: z.number().int(),
  modalidadeNome: z.string(),
  orgaoEntidade: OrgaoEntidadeSchema,
  unidadeOrgao: UnidadeOrgaoSchema,
  valorTotalEstimado: z.number().nullish(),
  /** Sem fuso na resposta: ver `paraUtc` em mapear.ts. */
  dataPublicacaoPncp: z.string(),
  dataAberturaProposta: z.string().nullish(),
  dataEncerramentoProposta: z.string().nullish(),
  linkSistemaOrigem: z.string().nullish(),
  linkProcessoEletronico: z.string().nullish(),
  /** Nome do sistema que publicou a contratação (ex.: "Compras.gov.br"). */
  usuarioNome: z.string().nullish(),
});
export type Contratacao = z.infer<typeof ContratacaoSchema>;

export const PaginaContratacoesSchema = z.object({
  data: z.array(ContratacaoSchema),
  totalRegistros: z.number().int(),
  totalPaginas: z.number().int(),
  numeroPagina: z.number().int(),
  paginasRestantes: z.number().int(),
});
export type PaginaContratacoes = z.infer<typeof PaginaContratacoesSchema>;

/** Schema `RecuperarDadosDocumentoCompraDTO` (API `pncp-api`, endpoint `.../arquivos`). */
export const ArquivoSchema = z.object({
  sequencialDocumento: z.number().int(),
  titulo: z.string(),
  url: z.string(),
  statusAtivo: z.boolean(),
  tipoDocumentoId: z.number().int(),
  tipoDocumentoNome: z.string(),
  dataPublicacaoPncp: z.string(),
});
export type Arquivo = z.infer<typeof ArquivoSchema>;

export const ListaArquivosSchema = z.array(ArquivoSchema);
