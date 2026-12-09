import { TetoDiarioAtingidoError } from "@radar/ai";
import { PerguntarEditalResponseSchema, type ErroPerguntaResponse, type PerguntarEditalResponse } from "@radar/shared";
import type { FastifyInstance } from "fastify";
import { K_PADRAO } from "../busca/index.js";
import {
  gerarResposta,
  gravarPergunta,
  prepararPergunta,
  resumoDoErro,
  type DepsPerguntas,
  type RespostaGerada,
} from "./fluxo.js";
import { carregarPrompt, PROMPT_VERSAO } from "./prompt.js";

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

    let gerada: RespostaGerada;
    try {
      gerada = await gerarResposta(deps, prompt, k, editalId, pergunta);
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

    const { limpa, tokensEntrada, tokensSaida } = gerada;
    const custo = gerada.custoEmbedding + gerada.custoChat;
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
