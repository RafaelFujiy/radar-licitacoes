import type { PrismaClient } from "@radar/db";
import { enfileirarDownload } from "../filas/filas.js";
import type { Logger } from "../log.js";
import { contratacaoParaEdital } from "../pncp/mapear.js";
import type { PncpCliente } from "../pncp/cliente.js";
import type { Contratacao } from "../pncp/schemas.js";
import type { Queue } from "bullmq";
import type { BaixarDocumentoJob } from "@radar/shared";

export interface DepsIngestao {
  db: PrismaClient;
  pncp: Pick<PncpCliente, "buscarContratacoes" | "listarArquivos">;
  filaDocumentos: Queue<BaixarDocumentoJob>;
  log: Logger;
}

export interface ResumoIngestao {
  editais: number;
  documentos: number;
  enfileirados: number;
  falhas: number;
}

/**
 * Ingere as contratações publicadas entre `inicio` e `fim` (datas UTC, inclusive).
 *
 * Idempotente: editais entram por upsert em `pncp_id`, documentos por upsert em (edital, url),
 * e o `jobId` do download é o id do documento. Rodar de novo atualiza o que mudou e não duplica nada.
 *
 * Falha do PNCP ao buscar a lista lança (o BullMQ tenta de novo). Falha em um edital é registrada
 * e o lote segue; se TODOS falharem, lança também, porque isso é o PNCP fora do ar, não um edital ruim.
 */
export async function ingerirPeriodo(inicio: Date, fim: Date, deps: DepsIngestao): Promise<ResumoIngestao> {
  const contratacoes = await deps.pncp.buscarContratacoes(inicio, fim);
  const resumo: ResumoIngestao = { editais: 0, documentos: 0, enfileirados: 0, falhas: 0 };
  let ultimoErro: unknown;

  for (const contratacao of contratacoes) {
    try {
      const r = await ingerirContratacao(contratacao, deps);
      resumo.editais += 1;
      resumo.documentos += r.documentos;
      resumo.enfileirados += r.enfileirados;
    } catch (erro) {
      resumo.falhas += 1;
      ultimoErro = erro;
      deps.log("error", "falha ao ingerir edital; seguindo com os outros", {
        pncpId: contratacao.numeroControlePNCP,
        erro: erro instanceof Error ? erro.message : String(erro),
      });
    }
  }

  deps.log("info", "ingestão concluída", { ...resumo, encontrados: contratacoes.length });
  if (contratacoes.length > 0 && resumo.falhas === contratacoes.length) {
    throw new Error("Todos os editais do lote falharam; provável falha do PNCP", { cause: ultimoErro });
  }
  return resumo;
}

async function ingerirContratacao(
  c: Contratacao,
  deps: DepsIngestao,
): Promise<{ documentos: number; enfileirados: number }> {
  // Lista antes de gravar: se o PNCP falhar aqui, o edital inteiro fica para a próxima rodada.
  const arquivos = await deps.pncp.listarArquivos(c.orgaoEntidade.cnpj, c.anoCompra, c.sequencialCompra);

  const dados = contratacaoParaEdital(c);
  const { pncpId, ...atualizavel } = dados;
  const edital = await deps.db.edital.upsert({
    where: { pncpId },
    create: dados,
    update: atualizavel,
    select: { id: true },
  });

  let enfileirados = 0;
  const ativos = arquivos.filter((a) => a.statusAtivo);
  for (const arquivo of ativos) {
    const doc = await deps.db.documento.upsert({
      where: { editalId_urlOrigem: { editalId: edital.id, urlOrigem: arquivo.url } },
      create: { editalId: edital.id, urlOrigem: arquivo.url, nome: arquivo.titulo },
      update: { nome: arquivo.titulo },
      select: { id: true, status: true },
    });
    // Só quem ainda não foi baixado entra na fila. O jobId fixo evita duplicata se o job ainda existir;
    // se um enfileiramento anterior falhou, esta rodada o recupera.
    if (doc.status === "pendente") {
      await enfileirarDownload(deps.filaDocumentos, doc.id);
      enfileirados += 1;
    }
  }
  return { documentos: ativos.length, enfileirados };
}
