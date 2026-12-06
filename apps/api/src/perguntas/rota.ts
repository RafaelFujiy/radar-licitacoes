import { TetoDiarioAtingidoError } from "@radar/ai";
import { PerguntarEditalResponseSchema, type ErroPerguntaResponse, type PerguntarEditalResponse } from "@radar/shared";
import type { FastifyInstance } from "fastify";
import { K_PADRAO } from "../busca/index.js";
import { limparCitacoes, NAO_ENCONTREI, type RespostaLimpa } from "./citacoes.js";
import { buscarContexto, gravarPergunta, prepararPergunta, resumoDoErro, type DepsPerguntas } from "./fluxo.js";
import { carregarPrompt, montarMensagemUsuario, PROMPT_VERSAO } from "./prompt.js";

export { ocultarSegredos, type DepsPerguntas } from "./fluxo.js";

/** POST /editais/:id/perguntas: pergunta em linguagem natural, resposta com citações de página (RAG). */
export function registrarRotaPerguntas(app: FastifyInstance, deps: DepsPerguntas): void {
  const { db } = deps;
  const prompt = deps.prompt ?? carregarPrompt("responder-edital", PROMPT_VERSAO);
  const k = deps.k ?? K_PADRAO;

  app.post("/editais/:id/perguntas", async (req, reply) => {
    const erro = (codigo: number, corpo: ErroPerguntaResponse) => reply.code(codigo).send(corpo);

    const preparo = await prepararPergunta(deps, req.body, req.params);
    if ("status" in preparo) return reply.code(preparo.status).send(preparo.corpo);
    const { editalId, pergunta } = preparo;

    let limpa: RespostaLimpa;
    let custoEmbedding: bigint;
    let tokensEntrada = 0;
    let tokensSaida = 0;
    let custoChat = 0n;
    try {
      const contexto = await buscarContexto(deps, k, editalId, pergunta);
      custoEmbedding = contexto.custoEmbedding;
      if (contexto.trechos.length === 0) {
        // Nada para o modelo ler: responder sem chamar o provedor (e sem gastar).
        limpa = { texto: NAO_ENCONTREI, citacoes: [] };
      } else {
        const r = await deps.ia.responder({
          sistema: prompt.sistema,
          mensagens: [{ role: "user", content: montarMensagemUsuario(contexto.trechos, pergunta) }],
        });
        limpa = limparCitacoes(r.texto, contexto.trechos);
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
      req.log.error(resumoDoErro(err), "falha ao responder pergunta");
      return erro(502, {
        erro: "provedor_indisponivel",
        mensagem: "Não foi possível obter a resposta agora. Tente de novo.",
      });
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
    });

    const corpo: PerguntarEditalResponse = {
      resposta: limpa.texto,
      citacoes: limpa.citacoes.map(({ documentoId, pagina, trecho }) => ({ documentoId, pagina, trecho })),
      custo: { microdolares: custo.toString(), tokensEntrada, tokensSaida },
    };
    return PerguntarEditalResponseSchema.parse(corpo);
  });
}
