import type { ZodType } from "zod";
import { PncpIndisponivelError, PncpRequisicaoInvalidaError, PncpRespostaInvalidaError } from "./erros.js";
import { ListaArquivosSchema, PaginaContratacoesSchema, type Arquivo, type Contratacao } from "./schemas.js";

export type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export interface PncpClienteOpcoes {
  consultaUrl: string;
  apiUrl: string;
  uf: string;
  modalidade: number;
  tentativas: number;
  timeoutMs: number;
  /** Espera base do backoff; 500 ms, 1 s, 2 s, 4 s... (com jitter). */
  esperaBaseMs?: number;
  /** Injetáveis para teste: fetch com servidor falso e espera sem relógio real. */
  fetchFn?: FetchFn;
  esperar?: (ms: number) => Promise<void>;
  aleatorio?: () => number;
}

const TAMANHO_PAGINA = 50; // máximo aceito pelo PNCP (mínimo 10).

/** "yyyyMMdd", o formato que a API de consultas exige. */
function formatarData(d: Date): string {
  return d.toISOString().slice(0, 10).replaceAll("-", "");
}

export class PncpCliente {
  private readonly fetchFn: FetchFn;
  private readonly esperar: (ms: number) => Promise<void>;
  private readonly aleatorio: () => number;
  private readonly esperaBaseMs: number;

  constructor(private readonly opcoes: PncpClienteOpcoes) {
    this.fetchFn = opcoes.fetchFn ?? ((url, init) => fetch(url, init));
    this.esperar = opcoes.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.aleatorio = opcoes.aleatorio ?? Math.random;
    this.esperaBaseMs = opcoes.esperaBaseMs ?? 500;
  }

  /** Todas as contratações do recorte publicadas entre `inicio` e `fim` (datas UTC, inclusive). */
  async buscarContratacoes(inicio: Date, fim: Date): Promise<Contratacao[]> {
    const todas: Contratacao[] = [];
    let pagina = 1;
    for (;;) {
      const params = new URLSearchParams({
        dataInicial: formatarData(inicio),
        dataFinal: formatarData(fim),
        codigoModalidadeContratacao: String(this.opcoes.modalidade),
        uf: this.opcoes.uf,
        pagina: String(pagina),
        tamanhoPagina: String(TAMANHO_PAGINA),
      });
      const url = `${this.opcoes.consultaUrl}/v1/contratacoes/publicacao?${params.toString()}`;
      const resposta = await this.pedirJson(url, PaginaContratacoesSchema);
      // 204 (sem resultados) chega como corpo vazio e vira página vazia.
      if (resposta === null) return todas;
      todas.push(...resposta.data);
      if (resposta.paginasRestantes <= 0 || pagina >= resposta.totalPaginas) return todas;
      pagina += 1;
    }
  }

  /** Arquivos (edital, termo de referência, anexos) de uma contratação. */
  async listarArquivos(cnpj: string, ano: number, sequencial: number): Promise<Arquivo[]> {
    const url = `${this.opcoes.apiUrl}/v1/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos`;
    return (await this.pedirJson(url, ListaArquivosSchema)) ?? [];
  }

  /** GET com timeout, retry e validação. Devolve `null` em 204. */
  private async pedirJson<T>(url: string, schema: ZodType<T>): Promise<T | null> {
    const { tentativas } = this.opcoes;
    let ultimoStatus: number | null = null;
    let ultimaCausa: unknown;

    for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
      try {
        const resposta = await this.fetchFn(url, {
          signal: AbortSignal.timeout(this.opcoes.timeoutMs),
        });
        ultimoStatus = resposta.status;
        if (resposta.status === 204) return null;
        if (resposta.ok) return this.validar(url, schema, await resposta.json());
        if (resposta.status !== 429 && resposta.status < 500) {
          throw new PncpRequisicaoInvalidaError(url, resposta.status, await resposta.text());
        }
        await resposta.body?.cancel();
      } catch (erro) {
        if (erro instanceof PncpRequisicaoInvalidaError || erro instanceof PncpRespostaInvalidaError) throw erro;
        // timeout, queda de rede ou corpo cortado: tenta de novo
        ultimoStatus = null;
        ultimaCausa = erro;
      }
      if (tentativa < tentativas) await this.esperar(this.backoff(tentativa));
    }
    throw new PncpIndisponivelError(url, tentativas, ultimoStatus, ultimaCausa);
  }

  /**
   * Backoff exponencial com "full jitter": sorteia entre 0 e base * 2^(n-1).
   * O sorteio evita que vários workers que falharam juntos voltem juntos e derrubem a API de novo.
   */
  private backoff(tentativa: number): number {
    return Math.floor(this.aleatorio() * this.esperaBaseMs * 2 ** (tentativa - 1));
  }

  private validar<T>(url: string, schema: ZodType<T>, corpo: unknown): T {
    const r = schema.safeParse(corpo);
    if (r.success) return r.data;
    throw new PncpRespostaInvalidaError(
      url,
      r.error.issues.map((i) => ({ caminho: i.path.join("."), mensagem: i.message })),
    );
  }
}
