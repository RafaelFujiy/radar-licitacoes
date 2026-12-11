import { randomUUID } from "node:crypto";
import { vetorFalso } from "@radar/ai/testing";
import { criarClienteDb, vetorParaSql, type PrismaClient } from "@radar/db";
import { urlBancoE2e } from "./config.js";

export function abrirBanco(): PrismaClient {
  return criarClienteDb(urlBancoE2e());
}

/** 17/12/2026, 08:29 em Brasília: o horário que os testes esperam ver na tela. */
export const PRAZO_E2E = new Date("2026-12-17T11:29:00Z");

export interface EditalCriado {
  editalId: string;
  documentoId: string;
  /** Único por edital: é como o teste acha o próprio edital na lista. */
  orgao: string;
}

/** Cada edital tem ID e texto únicos: os testes não dependem do seed nem uns dos outros. */
async function criarEdital(
  db: PrismaClient,
  status: "indexado" | "extraido",
  texto: string,
  dataEncerramento: Date | null = null,
): Promise<EditalCriado> {
  const sufixo = randomUUID();
  const orgao = `Prefeitura E2E ${sufixo}`;
  const edital = await db.edital.create({
    data: {
      pncpId: `e2e-${sufixo}`,
      portalOrigem: "PNCP",
      linkOrigem: `https://pncp.gov.br/e2e/${sufixo}`,
      orgao,
      objeto: `Aquisição de material cirúrgico (${sufixo})`,
      modalidade: "Pregão Eletrônico",
      uf: "SP",
      dataPublicacao: new Date(),
      dataEncerramento,
      statusProcessamento: status,
      documentos: {
        create: {
          urlOrigem: `https://pncp.gov.br/e2e/${sufixo}/edital.pdf`,
          nome: "edital.pdf",
          totalPaginas: 1,
          status,
          paginas: { create: { numero: 1, texto } },
        },
      },
    },
    include: { documentos: { select: { id: true } } },
  });
  const documentoId = edital.documentos[0]?.id;
  if (!documentoId) throw new Error("documento não criado");
  return { editalId: edital.id, documentoId, orgao };
}

/** Edital pronto para perguntas: documento extraído, páginas e um chunk com o vetor falso (o mesmo do modelo falso). */
export async function criarEditalIndexado(db: PrismaClient): Promise<EditalCriado> {
  const texto = `O prazo de entrega dos instrumentos cirúrgicos é de 10 dias corridos. Ref ${randomUUID()}.`;
  const criado = await criarEdital(db, "indexado", texto, PRAZO_E2E);
  await db.$executeRaw`
    INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
    VALUES (${randomUUID()}::uuid, ${criado.documentoId}::uuid, 1, 0, ${texto}, 20, ${vetorParaSql(vetorFalso(texto))}::vector)`;
  return criado;
}

/** Edital com documento extraído e sem chunks: ainda não dá para perguntar (o worker não sobe no E2E). */
export function criarEditalNaoIndexado(db: PrismaClient): Promise<EditalCriado> {
  return criarEdital(db, "extraido", `Texto ainda não indexado ${randomUUID()}.`);
}
