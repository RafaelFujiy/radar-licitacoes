import { TetoDiarioAtingidoError, type ServicoIa } from "@radar/ai";
import type { PrismaClient } from "@radar/db";
import { solicitarIndexacao } from "@radar/filas";
import {
  PerguntarEditalBodySchema,
  PerguntarEditalParamsSchema,
  PerguntarEditalResponseSchema,
  type EditalNaoProntoResponse,
  type ErroPerguntaResponse,
  type IndexarDocumentoJob,
  type PerguntarEditalResponse,
  type SemDocumentosLegiveisResponse,
} from "@radar/shared";
import type { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";
import { buscarTrechos, K_PADRAO } from "../busca/index.js";
import { limparCitacoes, NAO_ENCONTREI } from "./citacoes.js";
import { carregarPrompt, montarMensagemUsuario, PROMPT_VERSAO, type PromptCarregado } from "./prompt.js";

export interface DepsPerguntas {
  db: PrismaClient;
  /** O que a rota usa do serviço de IA: embedding da pergunta (busca) e a resposta do chat. */
  ia: Pick<ServicoIa, "gerarEmbeddings" | "responder">;
  /** Fila onde a indexação sob demanda é pedida quando o edital ainda não tem trechos. */
  filaIndexacao: Queue<IndexarDocumentoJob>;
  /** Prompt de sistema; por padrão, o `responder-edital.v1.md` lido do disco no boot. */
  prompt?: PromptCarregado;
  /** Quantos trechos entram no contexto (o card pede de 5 a 8). */
  k?: number;
}

/** Tira de uma mensagem de erro do provedor o que parece chave de API, antes de ela ir para o log. */
export function ocultarSegredos(texto: string): string {
  return texto.replace(/\b(sk|key|pk)-[A-Za-z0-9_-]{8,}/g, "$1-***");
}

/** POST /editais/:id/perguntas: pergunta em linguagem natural, resposta com citações de página (RAG). */
export function registrarRotaPerguntas(app: FastifyInstance, deps: DepsPerguntas): void {
  const { db } = deps;
  const prompt = deps.prompt ?? carregarPrompt("responder-edital", PROMPT_VERSAO);
  const k = deps.k ?? K_PADRAO;

  app.post("/editais/:id/perguntas", async (req, reply) => {
    const erro = (codigo: number, corpo: ErroPerguntaResponse) => reply.code(codigo).send(corpo);

    const body = PerguntarEditalBodySchema.safeParse(req.body);
    if (!body.success) {
      return erro(400, {
        erro: "pergunta_invalida",
        mensagem: "A pergunta deve ter de 3 a 500 caracteres.",
        problemas: body.error.issues.map((i) => i.message),
      });
    }
    const params = PerguntarEditalParamsSchema.safeParse(req.params);
    const edital = params.success
      ? await db.edital.findUnique({ where: { id: params.data.id }, select: { id: true } })
      : null;
    if (!edital) return erro(404, { erro: "edital_nao_encontrado", mensagem: "Edital não encontrado." });

    const indexado = await db.chunk.findFirst({ where: { documento: { editalId: edital.id } }, select: { id: true } });
    if (!indexado) {
      // Sem trechos: o que dá para fazer depende do estado dos documentos (o status é o único sinal que temos).
      const documentos = await db.documento.findMany({
        where: { editalId: edital.id },
        select: { status: true, motivoErro: true },
      });
      const tem = (...status: (typeof documentos)[number]["status"][]) =>
        documentos.some((d) => status.includes(d.status));
      if (tem("extraido")) {
        await solicitarIndexacao(edital.id, { db, fila: deps.filaIndexacao });
        const corpo: EditalNaoProntoResponse = { status: "indexando" };
        return reply.code(409).send(corpo);
      }
      if (tem("pendente", "baixado")) {
        // Ainda em download ou extração: a próxima pergunta, depois da extração, é que enfileira a indexação.
        const corpo: EditalNaoProntoResponse = { status: "processando" };
        return reply.code(409).send(corpo);
      }
      const corpo: SemDocumentosLegiveisResponse = {
        erro: "sem_documentos_legiveis",
        mensagem:
          "Não foi possível ler nenhum documento deste edital. Abra o edital no portal de origem para consultá-lo.",
        motivos: [...new Set(documentos.flatMap((d) => (d.motivoErro ? [d.motivoErro] : [])))],
      };
      return reply.code(422).send(corpo);
    }

    const { pergunta } = body.data;
    let custoEmbedding = 0n;
    const ia = {
      gerarEmbeddings: async (textos: string[]) => {
        const r = await deps.ia.gerarEmbeddings(textos);
        custoEmbedding += r.custoMicrodolares;
        return r;
      },
    };

    let resposta: PerguntarEditalResponse["resposta"];
    let citacoes: ReturnType<typeof limparCitacoes>["citacoes"];
    let tokensEntrada = 0;
    let tokensSaida = 0;
    let custoChat = 0n;
    try {
      const trechos = await buscarTrechos({ db, ia }, edital.id, pergunta, k);
      if (trechos.length === 0) {
        // Nada para o modelo ler: responder sem chamar o provedor (e sem gastar).
        resposta = NAO_ENCONTREI;
        citacoes = [];
      } else {
        const r = await deps.ia.responder({
          sistema: prompt.sistema,
          mensagens: [{ role: "user", content: montarMensagemUsuario(trechos, pergunta) }],
        });
        ({ texto: resposta, citacoes } = limparCitacoes(r.texto, trechos));
        tokensEntrada = r.tokensEntrada;
        tokensSaida = r.tokensSaida;
        custoChat = r.custoMicrodolares;
      }
    } catch (err) {
      if (err instanceof TetoDiarioAtingidoError) {
        return erro(429, {
          erro: "teto_diario_atingido",
          mensagem: "O limite diário de uso da IA foi atingido. Tente novamente amanhã.",
        });
      }
      // Só tipo e mensagem (sem chaves): o objeto de erro do SDK carrega o corpo da requisição, que tem o prompt.
      req.log.error(
        {
          tipo: err instanceof Error ? err.name : typeof err,
          mensagem: ocultarSegredos(String(err instanceof Error ? err.message : err)),
        },
        "falha ao responder pergunta",
      );
      return erro(502, {
        erro: "provedor_indisponivel",
        mensagem: "Não foi possível obter a resposta agora. Tente de novo.",
      });
    }

    const custo = custoEmbedding + custoChat;
    await db.pergunta.create({
      data: {
        editalId: edital.id,
        pergunta,
        resposta,
        citacoes: citacoes.map(({ pagina, chunkId, trecho }) => ({ pagina, chunkId, trecho })),
        tokensEntrada,
        tokensSaida,
        custoMicrodolares: custo,
        promptVersao: prompt.versao,
      },
    });

    const corpo: PerguntarEditalResponse = {
      resposta,
      citacoes: citacoes.map(({ pagina, trecho }) => ({ pagina, trecho })),
      custo: { microdolares: custo.toString(), tokensEntrada, tokensSaida },
    };
    return PerguntarEditalResponseSchema.parse(corpo);
  });
}
