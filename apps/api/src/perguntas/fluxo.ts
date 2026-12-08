import type { PrismaClient } from "@radar/db";
import { solicitarIndexacao } from "@radar/filas";
import {
  PerguntarEditalBodySchema,
  PerguntarEditalParamsSchema,
  type EditalNaoProntoResponse,
  type ErroPerguntaResponse,
  type IndexarDocumentoJob,
  type SemDocumentosLegiveisResponse,
  type TrechoEncontrado,
} from "@radar/shared";
import type { Queue } from "bullmq";
import type { ServicoIa } from "@radar/ai";
import { buscarTrechos } from "../busca/index.js";
import { limparCitacoes, NAO_ENCONTREI, type CitacaoExtraida, type RespostaLimpa } from "./citacoes.js";
import { montarMensagemUsuario, type PromptCarregado } from "./prompt.js";

/**
 * Os passos que a rota JSON (`POST /editais/:id/perguntas`) e a de streaming (`.../perguntas/stream`) compartilham:
 * validar, conferir se o edital já pode ser perguntado, buscar os trechos e gravar a conversa.
 * A ordem das checagens (400, 404, 409/422, busca, prompt) é a mesma nas duas rotas.
 */

export interface DepsPerguntas {
  db: PrismaClient;
  /** O que as rotas usam do serviço de IA: embedding da pergunta (busca) e a resposta do chat (inteira ou em streaming). */
  ia: Pick<ServicoIa, "gerarEmbeddings" | "responder" | "responderStream">;
  /** Fila onde a indexação sob demanda é pedida quando o edital ainda não tem trechos. */
  filaIndexacao: Queue<IndexarDocumentoJob>;
  /** Prompt de sistema; por padrão, o `responder-edital.v1.md` lido do disco no boot. */
  prompt?: PromptCarregado;
  /** Quantos trechos entram no contexto (o card pede de 5 a 8). */
  k?: number;
}

/** Resposta de erro ainda antes de qualquer IA: o status HTTP e o corpo já prontos para enviar. */
export type FalhaHttp =
  | { status: 400 | 404; corpo: ErroPerguntaResponse }
  | { status: 409; corpo: EditalNaoProntoResponse }
  | { status: 422; corpo: SemDocumentosLegiveisResponse };

const naoEncontrado = (): FalhaHttp => ({
  status: 404,
  corpo: { erro: "edital_nao_encontrado", mensagem: "Edital não encontrado." },
});

/** Confere o `:id` e devolve o edital, ou o 404. */
export async function acharEdital(db: PrismaClient, params: unknown): Promise<{ id: string } | FalhaHttp> {
  const p = PerguntarEditalParamsSchema.safeParse(params);
  const edital = p.success ? await db.edital.findUnique({ where: { id: p.data.id }, select: { id: true } }) : null;
  return edital ?? naoEncontrado();
}

/**
 * O edital já tem trechos para responder? `null` = sim. Sem trechos, o que dá para fazer depende do estado dos
 * documentos (o status é o único sinal que temos): `extraido` pede a indexação (409 indexando), `pendente` ou
 * `baixado` ainda estão em andamento (409 processando) e o resto é estado final (422).
 */
export async function verificarProntidao(
  deps: Pick<DepsPerguntas, "db" | "filaIndexacao">,
  editalId: string,
): Promise<FalhaHttp | null> {
  const { db } = deps;
  const indexado = await db.chunk.findFirst({ where: { documento: { editalId } }, select: { id: true } });
  if (indexado) return null;

  const documentos = await db.documento.findMany({ where: { editalId }, select: { status: true, motivoErro: true } });
  const tem = (...status: (typeof documentos)[number]["status"][]) => documentos.some((d) => status.includes(d.status));
  if (tem("extraido")) {
    await solicitarIndexacao(editalId, { db, fila: deps.filaIndexacao });
    return { status: 409, corpo: { status: "indexando" } };
  }
  if (tem("pendente", "baixado")) {
    // Ainda em download ou extração: o próximo pedido, depois da extração, é que enfileira a indexação.
    return { status: 409, corpo: { status: "processando" } };
  }
  return {
    status: 422,
    corpo: {
      erro: "sem_documentos_legiveis",
      mensagem:
        "Não foi possível ler nenhum documento deste edital. Abra o edital no portal de origem para consultá-lo.",
      motivos: [...new Set(documentos.flatMap((d) => (d.motivoErro ? [d.motivoErro] : [])))],
    },
  };
}

/** 400 (corpo), 404 (edital) e 409/422 (prontidão), nessa ordem. Sem falha, devolve o edital e a pergunta já aparada. */
export async function prepararPergunta(
  deps: Pick<DepsPerguntas, "db" | "filaIndexacao">,
  corpo: unknown,
  params: unknown,
): Promise<{ editalId: string; pergunta: string } | FalhaHttp> {
  const body = PerguntarEditalBodySchema.safeParse(corpo);
  if (!body.success) {
    return {
      status: 400,
      corpo: {
        erro: "pergunta_invalida",
        mensagem: "A pergunta deve ter de 3 a 500 caracteres.",
        problemas: body.error.issues.map((i) => i.message),
      },
    };
  }
  const edital = await acharEdital(deps.db, params);
  if ("status" in edital) return edital;
  const falha = await verificarProntidao(deps, edital.id);
  if (falha) return falha;
  return { editalId: edital.id, pergunta: body.data.pergunta };
}

/** Busca híbrida dos trechos, somando o custo do embedding da pergunta (que o serviço de IA já registrou em `uso_ia`). */
export async function buscarContexto(
  deps: Pick<DepsPerguntas, "db" | "ia">,
  k: number,
  editalId: string,
  pergunta: string,
): Promise<{ trechos: TrechoEncontrado[]; custoEmbedding: bigint }> {
  let custoEmbedding = 0n;
  const ia = {
    gerarEmbeddings: async (textos: string[]) => {
      const r = await deps.ia.gerarEmbeddings(textos);
      custoEmbedding += r.custoMicrodolares;
      return r;
    },
  };
  const trechos = await buscarTrechos({ db: deps.db, ia }, editalId, pergunta, k);
  return { trechos, custoEmbedding };
}

export interface RespostaGerada {
  /** Texto e citações já conferidas contra os trechos entregues ao modelo. */
  limpa: RespostaLimpa;
  trechos: TrechoEncontrado[];
  custoEmbedding: bigint;
  tokensEntrada: number;
  tokensSaida: number;
  custoChat: bigint;
}

/**
 * O miolo da rota JSON, sem HTTP nem gravação: busca híbrida, prompt versionado, resposta do chat e citações conferidas.
 * É também o que o eval (`evals/`) chama, para medir exatamente o caminho que o usuário percorre.
 * Sem trechos, responde "não encontrei no edital" sem chamar o provedor (e sem gastar).
 */
export async function gerarResposta(
  deps: Pick<DepsPerguntas, "db" | "ia">,
  prompt: PromptCarregado,
  k: number,
  editalId: string,
  pergunta: string,
): Promise<RespostaGerada> {
  const { trechos, custoEmbedding } = await buscarContexto(deps, k, editalId, pergunta);
  if (trechos.length === 0) {
    return {
      limpa: { texto: NAO_ENCONTREI, citacoes: [] },
      trechos,
      custoEmbedding,
      tokensEntrada: 0,
      tokensSaida: 0,
      custoChat: 0n,
    };
  }
  const r = await deps.ia.responder({
    sistema: prompt.sistema,
    mensagens: [{ role: "user", content: montarMensagemUsuario(trechos, pergunta) }],
  });
  return {
    limpa: limparCitacoes(r.texto, trechos),
    trechos,
    custoEmbedding,
    tokensEntrada: r.tokensEntrada,
    tokensSaida: r.tokensSaida,
    custoChat: r.custoMicrodolares,
  };
}

export interface ConversaParaGravar {
  editalId: string;
  pergunta: string;
  resposta: string;
  citacoes: CitacaoExtraida[];
  tokensEntrada: number;
  tokensSaida: number;
  custoMicrodolares: bigint;
  promptVersao: string;
  interrompida?: boolean;
}

/** Grava a conversa em `perguntas`. As citações vão como JSONB: `{ documentoId, pagina, chunkId, trecho }`. */
export async function gravarPergunta(db: PrismaClient, c: ConversaParaGravar): Promise<void> {
  await db.pergunta.create({
    data: {
      editalId: c.editalId,
      pergunta: c.pergunta,
      resposta: c.resposta,
      citacoes: c.citacoes.map(({ documentoId, pagina, chunkId, trecho }) => ({
        documentoId,
        pagina,
        chunkId,
        trecho,
      })),
      tokensEntrada: c.tokensEntrada,
      tokensSaida: c.tokensSaida,
      custoMicrodolares: c.custoMicrodolares,
      promptVersao: c.promptVersao,
      interrompida: c.interrompida ?? false,
    },
  });
}

/** Tira de uma mensagem de erro do provedor o que parece chave de API, antes de ela ir para o log. */
export function ocultarSegredos(texto: string): string {
  return texto.replace(/\b(sk|key|pk)-[A-Za-z0-9_-]{8,}/g, "$1-***");
}

/** Só tipo e mensagem (sem chaves): o objeto de erro do SDK carrega o corpo da requisição, que tem o prompt. */
export function resumoDoErro(err: unknown): { tipo: string; mensagem: string } {
  return {
    tipo: err instanceof Error ? err.name : typeof err,
    mensagem: ocultarSegredos(String(err instanceof Error ? err.message : err)),
  };
}
