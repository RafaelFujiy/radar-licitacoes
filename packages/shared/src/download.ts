import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { z } from "zod";

/**
 * Download de arquivo em streaming com limite de tamanho e timeout, usado pelo worker (que grava em disco)
 * e pela api (que repassa ao navegador). Só roda em Node: fica fora do `index.ts` para o front não importar.
 */

/** Variáveis de ambiente do download de documentos: as mesmas no worker (grava) e na api (repassa). */
export const DownloadConfigSchema = z.object({
  DOCUMENTOS_TAMANHO_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .default(50 * 1024 * 1024),
  DOCUMENTOS_TIMEOUT_MS: z.coerce.number().int().min(100).default(120_000),
});

export type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export interface OpcoesDownload {
  tamanhoMaxBytes: number;
  /** Vale para a transferência inteira (cabeçalhos e corpo), não só para a primeira resposta. */
  timeoutMs: number;
  /** Injetável para teste (servidor de arquivos falso). */
  fetchFn?: FetchFn;
}

/** Falha de rede, timeout ou HTTP diferente de 2xx: pode passar sozinha, então vale tentar de novo. */
export class DownloadFalhouError extends Error {
  override readonly name = "DownloadFalhouError";
  constructor(
    readonly url: string,
    mensagem: string,
    cause?: unknown,
  ) {
    super(`Download falhou em ${url}: ${mensagem}`, cause === undefined ? undefined : { cause });
  }
}

/** O arquivo passou do limite: repetir não adianta. */
export class ArquivoGrandeDemaisError extends Error {
  override readonly name = "ArquivoGrandeDemaisError";
  constructor(
    readonly url: string,
    readonly limiteBytes: number,
  ) {
    super(`Arquivo acima do limite de ${limiteBytes} bytes em ${url}; download abortado`);
  }
}

/** Repassa os pedaços e para (erro) assim que a soma passa do limite: o arquivo nunca fica inteiro em memória. */
async function* limitar(fonte: AsyncIterable<Buffer>, url: string, limite: number): AsyncGenerator<Buffer> {
  let bytes = 0;
  for await (const pedaco of fonte) {
    bytes += pedaco.length;
    if (bytes > limite) throw new ArquivoGrandeDemaisError(url, limite);
    yield pedaco;
  }
}

/**
 * Abre o download e devolve o corpo como stream de Node. Lança `DownloadFalhouError` (rede, timeout, HTTP não 2xx)
 * ou `ArquivoGrandeDemaisError` (`content-length` já acima do limite) antes de devolver; se o limite estourar
 * ou a rede cair no meio da leitura, o erro sai do próprio stream. Destruir o stream cancela o download.
 */
export async function abrirDownload(url: string, opcoes: OpcoesDownload): Promise<Readable> {
  const fetchFn = opcoes.fetchFn ?? ((u, init) => fetch(u, init));
  const sinal = AbortSignal.timeout(opcoes.timeoutMs);
  let resposta: Response;
  try {
    resposta = await fetchFn(url, { signal: sinal });
  } catch (erro) {
    throw new DownloadFalhouError(url, erro instanceof Error ? erro.message : String(erro), erro);
  }
  if (!resposta.ok) {
    await resposta.body?.cancel();
    throw new DownloadFalhouError(url, `HTTP ${resposta.status}`);
  }
  if (!resposta.body) throw new DownloadFalhouError(url, "resposta sem corpo");
  const declarado = Number(resposta.headers.get("content-length"));
  if (declarado > opcoes.tamanhoMaxBytes) {
    await resposta.body.cancel();
    throw new ArquivoGrandeDemaisError(url, opcoes.tamanhoMaxBytes);
  }
  return Readable.from(
    limitar(Readable.fromWeb(resposta.body as WebReadableStream<Uint8Array>), url, opcoes.tamanhoMaxBytes),
  );
}
