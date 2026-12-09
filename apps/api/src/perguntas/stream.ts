import { TetoDiarioAtingidoError } from "@radar/ai";
import {
  PARTE_RESPOSTA,
  PerguntarEditalResponseSchema,
  type ErroStream,
  type PerguntarEditalResponse,
} from "@radar/shared";
import { createUIMessageStream, pipeUIMessageStreamToResponse } from "ai";
import type { FastifyInstance } from "fastify";
import { K_PADRAO } from "../busca/index.js";
import { limparCitacoes, NAO_ENCONTREI, type RespostaLimpa } from "./citacoes.js";
import { buscarContexto, gravarPergunta, prepararPergunta, resumoDoErro, type DepsPerguntas } from "./fluxo.js";
import { carregarPrompt, montarMensagemUsuario, PROMPT_VERSAO } from "./prompt.js";

/** Uma citação `[p. 3` que o corte deixou sem fechar não vale nada: sai junto com o resto da frase quebrada. */
const CITACAO_ABERTA = /\s*\[[^\]]*$/;

/**
 * POST /editais/:id/perguntas/stream: a mesma pergunta da rota JSON, respondida no formato de stream de UI do AI SDK
 * (SSE): `text-delta` com os pedaços e, no fim, uma parte `data-resposta` com `{ resposta, citacoes, custo }`.
 *
 * - 400, 404, 409 e 422 saem como JSON comum, antes de abrir o stream (a mesma ordem da rota JSON).
 * - Depois de aberto, o status HTTP já é 200: teto e erro do provedor viram partes `error` com um código
 *   (`teto_diario_atingido`, `erro_provedor`), sem detalhe.
 * - Cliente que desconecta no meio: grava o texto parcial com `interrompida = true`.
 */
export function registrarRotaPerguntasStream(app: FastifyInstance, deps: DepsPerguntas): void {
  const { db } = deps;
  const prompt = deps.prompt ?? carregarPrompt("responder-edital", PROMPT_VERSAO);
  const k = deps.k ?? K_PADRAO;

  app.post("/editais/:id/perguntas/stream", async (req, reply) => {
    const preparo = await prepararPergunta(deps, req.body, req.params);
    if ("status" in preparo) return reply.code(preparo.status).send(preparo.corpo);
    const { editalId, pergunta } = preparo;

    // O cliente foi embora (aba fechada, botão de parar) se a conexão fechou antes de a resposta terminar.
    const desconexao = new AbortController();
    reply.raw.once("close", () => {
      if (!reply.raw.writableFinished) desconexao.abort();
    });

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        const erro = (codigo: ErroStream) => writer.write({ type: "error", errorText: codigo });
        writer.write({ type: "start" });
        try {
          const contexto = await buscarContexto(deps, k, editalId, pergunta);
          const { trechos, custoEmbedding } = contexto;

          let limpa: RespostaLimpa;
          let tokensEntrada = 0;
          let tokensSaida = 0;
          let custoChat = 0n;
          let interrompida = false;
          if (trechos.length === 0) {
            // Nada para o modelo ler: responder sem chamar o provedor (e sem gastar).
            limpa = { texto: NAO_ENCONTREI, citacoes: [] };
            writer.write({ type: "text-start", id: "resposta" });
            writer.write({ type: "text-delta", id: "resposta", delta: limpa.texto });
            writer.write({ type: "text-end", id: "resposta" });
          } else {
            if (desconexao.signal.aborted) return; // foi embora durante a busca: nem chama o provedor
            const { textos, concluida } = await deps.ia.responderStream({
              sistema: prompt.sistema,
              mensagens: [{ role: "user", content: montarMensagemUsuario(trechos, pergunta) }],
              sinal: desconexao.signal,
            });
            writer.write({ type: "text-start", id: "resposta" });
            try {
              for await (const pedaco of textos) writer.write({ type: "text-delta", id: "resposta", delta: pedaco });
            } catch (err) {
              await concluida; // o uso já foi gravado; só falta contar ao cliente
              throw err;
            }
            writer.write({ type: "text-end", id: "resposta" });
            const r = await concluida;
            interrompida = r.interrompida;
            tokensEntrada = r.tokensEntrada;
            tokensSaida = r.tokensSaida;
            custoChat = r.custoMicrodolares;
            if (!r.usoRegistrado) {
              req.log.error({ editalId, custoMicrodolares: r.custoMicrodolares.toString() }, "uso_ia não gravado");
            }
            limpa = limparCitacoes(interrompida ? r.texto.replace(CITACAO_ABERTA, "") : r.texto, trechos);
          }

          const custo = custoEmbedding + custoChat;
          await gravarPergunta(db, {
            editalId,
            pergunta,
            resposta: limpa.texto,
            citacoes: limpa.citacoes,
            tokensEntrada,
            tokensSaida,
            custoMicrodolares: custo,
            promptVersao: prompt.versao,
            interrompida,
          });
          if (interrompida) return; // ninguém mais está lendo

          const final: PerguntarEditalResponse = {
            resposta: limpa.texto,
            citacoes: limpa.citacoes.map(({ documentoId, pagina, trecho }) => ({ documentoId, pagina, trecho })),
            custo: { microdolares: custo.toString(), tokensEntrada, tokensSaida },
          };
          writer.write({ type: PARTE_RESPOSTA, data: PerguntarEditalResponseSchema.parse(final) });
          writer.write({ type: "finish" });
        } catch (err) {
          if (!(err instanceof TetoDiarioAtingidoError))
            req.log.error(resumoDoErro(err), "falha ao responder pergunta");
          erro(err instanceof TetoDiarioAtingidoError ? "teto_diario_atingido" : "erro_provedor");
        }
      },
      // Qualquer erro que escape do `execute` chega ao cliente só como código, nunca com a mensagem do provedor.
      onError: (err) => {
        req.log.error(resumoDoErro(err), "falha no stream de perguntas");
        return "erro_provedor" satisfies ErroStream;
      },
    });

    // O AI SDK escreve direto na resposta do Node: o Fastify não deve mais mexer nela.
    reply.hijack();
    await pipeUIMessageStreamToResponse({ response: reply.raw, stream });
  });
}
