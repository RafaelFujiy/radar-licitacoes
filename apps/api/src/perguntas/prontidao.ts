import type { EditalProntoResponse } from "@radar/shared";
import type { FastifyInstance } from "fastify";
import { acharEdital, verificarProntidao, type DepsPerguntas } from "./fluxo.js";

/**
 * GET /editais/:id/prontidao: o edital já pode ser perguntado? É o que a tela consulta ao abrir e a cada poucos
 * segundos enquanto o edital é preparado, sem gastar IA. Responde com os mesmos estados da rota de perguntas:
 * 200 pronto, 409 indexando/processando (e, como lá, pede a indexação se houver documento extraído),
 * 422 sem documentos legíveis e 404.
 */
export function registrarRotaProntidao(app: FastifyInstance, deps: Pick<DepsPerguntas, "db" | "filaIndexacao">): void {
  app.get("/editais/:id/prontidao", async (req, reply) => {
    const edital = await acharEdital(deps.db, req.params);
    if ("status" in edital) return reply.code(edital.status).send(edital.corpo);
    const falha = await verificarProntidao(deps, edital.id);
    if (falha) return reply.code(falha.status).send(falha.corpo);
    const corpo: EditalProntoResponse = { status: "pronto" };
    return corpo;
  });
}
