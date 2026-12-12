import type { FastifyInstance } from "fastify";
import type { Prisma, PrismaClient } from "@radar/db";
import {
  EditalDetalheSchema,
  ListarEditaisQuerySchema,
  ListarEditaisResponseSchema,
  PerguntarEditalParamsSchema,
  type EditalDetalhe,
  type EditalResumo,
  type ListarEditaisResponse,
} from "@radar/shared";
import { codificarCursor, decodificarCursor } from "./cursor.js";

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const SO_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** `publicadoAte` com data sem hora vale o dia inteiro (UTC): o limite exclusivo é o início do dia seguinte. */
function limiteSuperior(publicadoAte: string): Prisma.DateTimeFilter {
  const data = new Date(publicadoAte);
  return SO_DATA.test(publicadoAte) ? { lt: new Date(data.getTime() + UM_DIA_MS) } : { lte: data };
}

/** O edital como a api o devolve (a lista e o detalhe usam o mesmo desenho). */
function resumoDe(e: Prisma.EditalGetPayload<object>): EditalResumo {
  return {
    id: e.id,
    orgao: e.orgao,
    objeto: e.objeto,
    modalidade: e.modalidade,
    uf: e.uf,
    portalOrigem: e.portalOrigem,
    linkOrigem: e.linkOrigem,
    valorEstimadoCentavos: e.valorEstimadoCentavos === null ? null : e.valorEstimadoCentavos.toString(),
    dataPublicacao: e.dataPublicacao.toISOString(),
    dataAbertura: e.dataAbertura === null ? null : e.dataAbertura.toISOString(),
    dataEncerramento: e.dataEncerramento === null ? null : e.dataEncerramento.toISOString(),
    statusProcessamento: e.statusProcessamento,
  };
}

/** GET /editais: filtros combináveis, ordem por publicação (mais recentes primeiro) e paginação por cursor. */
export function registrarRotaEditais(app: FastifyInstance, db: PrismaClient): void {
  app.get("/editais", async (req, reply) => {
    const query = ListarEditaisQuerySchema.safeParse(req.query);
    if (!query.success) {
      return reply.code(400).send({ erro: "consulta_invalida", problemas: query.error.issues.map((i) => i.message) });
    }
    const { uf, portalOrigem, modalidade, publicadoDe, publicadoAte, status, cursor, limite } = query.data;

    const posicao = cursor === undefined ? null : decodificarCursor(cursor);
    if (cursor !== undefined && posicao === null) {
      return reply.code(400).send({ erro: "cursor_invalido" });
    }

    const publicacao: Prisma.DateTimeFilter = {
      ...(publicadoDe === undefined ? {} : { gte: new Date(publicadoDe) }),
      ...(publicadoAte === undefined ? {} : limiteSuperior(publicadoAte)),
    };
    const where: Prisma.EditalWhereInput = {
      ...(uf === undefined ? {} : { uf }),
      ...(portalOrigem === undefined ? {} : { portalOrigem }),
      ...(modalidade === undefined ? {} : { modalidade }),
      ...(status === undefined ? {} : { statusProcessamento: status }),
      ...(Object.keys(publicacao).length === 0 ? {} : { dataPublicacao: publicacao }),
      // Depois do cursor: publicado antes, ou na mesma data com id menor (desempate estável).
      ...(posicao === null
        ? {}
        : {
            OR: [
              { dataPublicacao: { lt: posicao.dataPublicacao } },
              { dataPublicacao: posicao.dataPublicacao, id: { lt: posicao.id } },
            ],
          }),
    };

    // Pede um a mais só para saber se existe próxima página.
    const linhas = await db.edital.findMany({
      where,
      orderBy: [{ dataPublicacao: "desc" }, { id: "desc" }],
      take: limite + 1,
    });
    const pagina = linhas.slice(0, limite);
    const ultimo = pagina.at(-1);

    const body: ListarEditaisResponse = {
      itens: pagina.map(resumoDe),
      proximoCursor: linhas.length > limite && ultimo ? codificarCursor(ultimo) : null,
    };
    return ListarEditaisResponseSchema.parse(body);
  });

  /** GET /editais/:id: o edital, os documentos (com status e motivo de erro) e se já há trechos indexados. */
  app.get("/editais/:id", async (req, reply) => {
    const params = PerguntarEditalParamsSchema.safeParse(req.params);
    const edital = params.success
      ? await db.edital.findUnique({
          where: { id: params.data.id },
          include: {
            documentos: {
              select: { id: true, nome: true, status: true, motivoErro: true },
              orderBy: [{ criadoEm: "asc" }, { id: "asc" }],
            },
          },
        })
      : null;
    if (!edital) return reply.code(404).send({ erro: "edital_nao_encontrado", mensagem: "Edital não encontrado." });

    const indexado = await db.chunk.findFirst({ where: { documento: { editalId: edital.id } }, select: { id: true } });
    const body: EditalDetalhe = { ...resumoDe(edital), documentos: edital.documentos, indexado: indexado !== null };
    return EditalDetalheSchema.parse(body);
  });
}
