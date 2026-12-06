import type { MotivoErro } from "@radar/shared";

/** Erro sem conserto: repetir o job não adianta. O documento vira `erro` com este motivo na hora. */
export class DocumentoInvalidoError extends Error {
  override readonly name = "DocumentoInvalidoError";
  constructor(
    readonly motivo: MotivoErro,
    mensagem: string,
    cause?: unknown,
  ) {
    super(mensagem, cause === undefined ? undefined : { cause });
  }
}

/** Falha de rede, timeout ou HTTP diferente de 2xx: pode passar sozinha, então o BullMQ tenta de novo. */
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
