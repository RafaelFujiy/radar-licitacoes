/** Erros do cliente do PNCP. Quem chama decide o que fazer pelo tipo, sem ler mensagem. */

/** O PNCP não respondeu com sucesso mesmo depois de todas as tentativas (5xx, 429, timeout, rede). */
export class PncpIndisponivelError extends Error {
  override readonly name = "PncpIndisponivelError";
  constructor(
    readonly url: string,
    readonly tentativas: number,
    readonly ultimoStatus: number | null,
    cause?: unknown,
  ) {
    super(
      `PNCP indisponível após ${tentativas} tentativa(s) em ${url} (último status: ${ultimoStatus ?? "sem resposta"})`,
      { cause },
    );
  }
}

/** O PNCP recusou a requisição (4xx diferente de 429). Repetir não adianta. */
export class PncpRequisicaoInvalidaError extends Error {
  override readonly name = "PncpRequisicaoInvalidaError";
  constructor(
    readonly url: string,
    readonly status: number,
    readonly corpo: string,
  ) {
    super(`PNCP recusou a requisição (${status}) em ${url}: ${corpo.slice(0, 200)}`);
  }
}

/** A resposta chegou, mas não bate com o schema Zod. `campos` lista cada caminho inválido. */
export class PncpRespostaInvalidaError extends Error {
  override readonly name = "PncpRespostaInvalidaError";
  constructor(
    readonly url: string,
    readonly campos: readonly { caminho: string; mensagem: string }[],
  ) {
    super(`Resposta do PNCP fora do schema em ${url}: ${campos.map((c) => `${c.caminho} (${c.mensagem})`).join("; ")}`);
  }
}
