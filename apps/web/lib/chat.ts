import { EditalNaoProntoResponseSchema, SemDocumentosLegiveisResponseSchema, type MotivoErro } from "@radar/shared";

/** De quanto em quanto tempo a tela pergunta se o edital já foi preparado (sem gastar IA). */
export const INTERVALO_PRONTIDAO_MS = 5_000;

/** Em que pé está o edital para o chat: pode perguntar, está sendo preparado ou não dá para ler. */
export type EstadoChat = { tipo: "pronto" } | { tipo: "preparando" } | { tipo: "sem_leitura"; motivos: MotivoErro[] };

/** Aviso sobre a última resposta: o limite diário de IA ou uma falha do provedor. */
export type AvisoChat = "teto" | "provedor";

export const chatHabilitado = (estado: EstadoChat) => estado.tipo === "pronto";

/** Texto do aviso, na voz da tela. */
export const MENSAGEM_AVISO: Record<AvisoChat, string> = {
  teto: "Limite diário de IA atingido. Tente novamente amanhã.",
  provedor: "Erro ao responder. Tente de novo.",
};

/**
 * A resposta de `GET /editais/:id/prontidao` (e o 409/422 da pergunta, que têm o mesmo desenho) vira o estado do chat.
 * Qualquer outra coisa (404, 5xx, corpo estranho) não prova que o edital está pronto nem que não tem jeito:
 * volta `null` e a tela continua como estava.
 */
export function estadoDaProntidao(status: number, corpo: unknown): EstadoChat | null {
  if (status === 200) return { tipo: "pronto" };
  if (status === 409 && EditalNaoProntoResponseSchema.safeParse(corpo).success) return { tipo: "preparando" };
  if (status === 422) {
    const r = SemDocumentosLegiveisResponseSchema.safeParse(corpo);
    if (r.success) return { tipo: "sem_leitura", motivos: r.data.motivos };
  }
  return null;
}

/**
 * O `Error` do `useChat` traz, na mensagem, o corpo da resposta com erro HTTP (409 e 422 vêm como JSON, antes de o
 * stream abrir) ou o código da parte `error` do stream (`teto_diario_atingido`, `erro_provedor`). Qualquer outra
 * coisa (proxy fora do ar, corpo desconhecido) é tratada como falha do provedor: "erro ao responder, tente de novo".
 */
export function classificarErro(mensagem: string): { estado: EstadoChat } | { aviso: AvisoChat } {
  if (mensagem === "teto_diario_atingido") return { aviso: "teto" };
  try {
    const corpo: unknown = JSON.parse(mensagem);
    if (EditalNaoProntoResponseSchema.safeParse(corpo).success) return { estado: { tipo: "preparando" } };
    const semLeitura = SemDocumentosLegiveisResponseSchema.safeParse(corpo);
    if (semLeitura.success) return { estado: { tipo: "sem_leitura", motivos: semLeitura.data.motivos } };
  } catch {
    // Não é JSON: cai no aviso genérico.
  }
  return { aviso: "provedor" };
}

/** Motivo de erro de um documento em português, para a tela explicar por que o edital não foi lido. */
export const ROTULO_MOTIVO: Record<MotivoErro, string> = {
  FORMATO_NAO_SUPORTADO: "formato de arquivo não suportado (só PDF)",
  PDF_SEM_TEXTO: "PDF sem texto (provavelmente escaneado)",
  DOWNLOAD_FALHOU: "não foi possível baixar o arquivo do portal",
  PDF_CORROMPIDO: "PDF corrompido ou protegido",
};
