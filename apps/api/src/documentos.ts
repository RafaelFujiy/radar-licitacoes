import type { PrismaClient } from "@radar/db";
import { PerguntarEditalParamsSchema } from "@radar/shared";
import {
  abrirDownload,
  ArquivoGrandeDemaisError,
  DownloadFalhouError,
  type OpcoesDownload,
} from "@radar/shared/download";
import type { FastifyInstance } from "fastify";
import { resumoDoErro } from "./perguntas/fluxo.js";

export type OpcoesArquivo = OpcoesDownload;

/** Nome do arquivo no cabeçalho: só ASCII simples no `filename`, o nome inteiro (UTF-8) em `filename*`. */
function contentDisposition(nome: string): string {
  const ascii = nome.replace(/[^\x20-\x7e]/g, "_").replace(/["\\/]/g, "_");
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

/**
 * GET /documentos/:id/arquivo: busca o PDF na URL oficial (`url_origem`) e repassa ao navegador em streaming,
 * `inline`, para abrir numa aba na página citada (`#page=N`). Não guarda o arquivo: nada em disco, nada em memória
 * além do pedaço em trânsito. O limite de tamanho e o timeout são os do worker.
 */
export function registrarRotaDocumentos(app: FastifyInstance, db: PrismaClient, opcoes: OpcoesArquivo): void {
  app.get("/documentos/:id/arquivo", async (req, reply) => {
    const params = PerguntarEditalParamsSchema.safeParse(req.params);
    const documento = params.success
      ? await db.documento.findUnique({ where: { id: params.data.id }, select: { urlOrigem: true, nome: true } })
      : null;
    if (!documento)
      return reply.code(404).send({ erro: "documento_nao_encontrado", mensagem: "Documento não encontrado." });

    let corpo;
    try {
      corpo = await abrirDownload(documento.urlOrigem, opcoes);
    } catch (err) {
      if (!(err instanceof DownloadFalhouError || err instanceof ArquivoGrandeDemaisError)) throw err;
      req.log.warn(resumoDoErro(err), "falha ao baixar o documento do portal");
      return reply
        .code(502)
        .send({ erro: "portal_indisponivel", mensagem: "Não foi possível obter o documento no portal de origem." });
    }
    // O cliente fechou a aba: para de ler do portal.
    reply.raw.once("close", () => corpo.destroy());
    return reply
      .header("content-type", "application/pdf")
      .header("content-disposition", contentDisposition(documento.nome))
      .header("cache-control", "private, no-store")
      .send(corpo);
  });
}
