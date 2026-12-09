import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { abrirDownload, ArquivoGrandeDemaisError, type OpcoesDownload } from "@radar/shared/download";
import { DocumentoInvalidoError, DownloadFalhouError } from "./erros.js";

export type { OpcoesDownload };

export interface ArquivoBaixado {
  /** Caminho do arquivo temporário; só existe durante o callback de `comArquivoBaixado`. */
  caminho: string;
  sha256: string;
  bytes: number;
}

const ASSINATURA_PDF = "%PDF-";

/**
 * Baixa `url` em streaming para um arquivo temporário, calculando o SHA-256 durante a leitura
 * (o arquivo nunca fica inteiro em memória), e entrega o arquivo a `usar`. O temporário some no `finally`,
 * dê certo ou não.
 *
 * - HTTP fora de 2xx, rede e timeout viram `DownloadFalhouError` (vale tentar de novo).
 * - Acima do limite: aborta a leitura e lança `DocumentoInvalidoError` (DOWNLOAD_FALHOU, sem nova tentativa).
 * - O tipo vem dos primeiros bytes (`%PDF-`), nunca da extensão nem do content-type.
 */
export async function comArquivoBaixado<T>(
  url: string,
  opcoes: OpcoesDownload,
  usar: (arquivo: ArquivoBaixado) => Promise<T>,
): Promise<T> {
  const pasta = await mkdtemp(join(tmpdir(), "radar-doc-"));
  try {
    const arquivo = await baixar(url, join(pasta, "documento.bin"), opcoes);
    await exigirPdf(arquivo.caminho);
    return await usar(arquivo);
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}

async function baixar(url: string, caminho: string, opcoes: OpcoesDownload): Promise<ArquivoBaixado> {
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    const corpo = await abrirDownload(url, opcoes);
    const somar = new Transform({
      transform(pedaco: Buffer, _enc, cb) {
        bytes += pedaco.length;
        hash.update(pedaco);
        cb(null, pedaco);
      },
    });
    await pipeline(corpo, somar, createWriteStream(caminho));
    return { caminho, sha256: hash.digest("hex"), bytes };
  } catch (erro) {
    // Passou do limite: arquivo inválido, repetir não adianta. O resto (rede, timeout, HTTP) é transitório.
    if (erro instanceof ArquivoGrandeDemaisError) throw new DocumentoInvalidoError("DOWNLOAD_FALHOU", erro.message);
    if (erro instanceof DocumentoInvalidoError || erro instanceof DownloadFalhouError) throw erro;
    throw new DownloadFalhouError(url, erro instanceof Error ? erro.message : String(erro), erro);
  }
}

async function exigirPdf(caminho: string): Promise<void> {
  const arquivo = await open(caminho, "r");
  try {
    const inicio = Buffer.alloc(ASSINATURA_PDF.length);
    const { bytesRead } = await arquivo.read(inicio, 0, inicio.length, 0);
    if (inicio.toString("latin1", 0, bytesRead) !== ASSINATURA_PDF) {
      throw new DocumentoInvalidoError(
        "FORMATO_NAO_SUPORTADO",
        `Os primeiros bytes não são de um PDF (${inicio.subarray(0, bytesRead).toString("hex")})`,
      );
    }
  } finally {
    await arquivo.close();
  }
}
