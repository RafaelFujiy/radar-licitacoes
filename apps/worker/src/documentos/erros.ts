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

// A falha de download é a mesma da api (que também baixa o PDF): mora em `@radar/shared/download`.
export { DownloadFalhouError } from "@radar/shared/download";
