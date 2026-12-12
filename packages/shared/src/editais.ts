import { z } from "zod";
import { MotivoErroSchema } from "./documentos.js";

/** Mesmos valores do enum `StatusProcessamento` do banco (packages/db/prisma/schema.prisma). */
export const StatusProcessamentoSchema = z.enum(["pendente", "baixado", "extraido", "indexado", "erro"]);
export type StatusProcessamento = z.infer<typeof StatusProcessamentoSchema>;

export const LIMITE_PADRAO = 20;
export const LIMITE_MAXIMO = 100;

/** Data (`2026-03-01`) ou instante ISO 8601 com fuso (`2026-03-01T12:00:00Z`). */
const DataIsoSchema = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

/**
 * GET /editais: querystring. Todos os filtros são opcionais e se combinam com "e".
 * Quem filtra e ordena é a API; o front só repassa o que o usuário escolheu.
 */
export const ListarEditaisQuerySchema = z.object({
  uf: z
    .string()
    .length(2)
    .transform((uf) => uf.toUpperCase())
    .optional(),
  portalOrigem: z.string().min(1).optional(),
  modalidade: z.string().min(1).optional(),
  /** Publicado a partir de (inclusive). */
  publicadoDe: DataIsoSchema.optional(),
  /** Publicado até (inclusive; numa data sem hora, vale o dia inteiro em UTC). */
  publicadoAte: DataIsoSchema.optional(),
  status: StatusProcessamentoSchema.optional(),
  /** Opaco: devolvido em `proximoCursor`, nunca montado pelo cliente. */
  cursor: z.string().min(1).optional(),
  limite: z.coerce.number().int().min(1).max(LIMITE_MAXIMO).default(LIMITE_PADRAO),
});
export type ListarEditaisQuery = z.infer<typeof ListarEditaisQuerySchema>;

export const EditalResumoSchema = z.object({
  id: z.uuid(),
  orgao: z.string(),
  objeto: z.string(),
  modalidade: z.string(),
  uf: z.string(),
  portalOrigem: z.string(),
  linkOrigem: z.string(),
  /** Centavos como string inteira (JSON não tem BigInt); nulo quando o órgão não informa. */
  valorEstimadoCentavos: z.string().regex(/^\d+$/).nullable(),
  dataPublicacao: z.iso.datetime(),
  dataAbertura: z.iso.datetime().nullable(),
  dataEncerramento: z.iso.datetime().nullable(),
  statusProcessamento: StatusProcessamentoSchema,
});
export type EditalResumo = z.infer<typeof EditalResumoSchema>;

export const ListarEditaisResponseSchema = z.object({
  itens: z.array(EditalResumoSchema),
  /** Nulo na última página. */
  proximoCursor: z.string().nullable(),
});
export type ListarEditaisResponse = z.infer<typeof ListarEditaisResponseSchema>;

/** Um documento do edital na tela de detalhe: nome, em que pé está e, se falhou, por quê. */
export const DocumentoResumoSchema = z.object({
  id: z.uuid(),
  nome: z.string(),
  status: StatusProcessamentoSchema,
  motivoErro: MotivoErroSchema.nullable(),
});
export type DocumentoResumo = z.infer<typeof DocumentoResumoSchema>;

/** GET /editais/:id: o edital, os documentos e se já dá para perguntar (há ao menos um trecho indexado). */
export const EditalDetalheSchema = EditalResumoSchema.extend({
  documentos: z.array(DocumentoResumoSchema),
  indexado: z.boolean(),
});
export type EditalDetalhe = z.infer<typeof EditalDetalheSchema>;
