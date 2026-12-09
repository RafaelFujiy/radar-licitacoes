import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import type { FastifyInstance } from "fastify";
import { MockAgent, fetch as undiciFetch } from "undici";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

const ORIGEM = "https://arquivos.test";
const PDF = Buffer.from("%PDF-1.7\nconteúdo qualquer do arquivo\n%%EOF");

let banco: BancoDeTeste;
let agent: MockAgent;
let app: FastifyInstance | undefined;
let sequencia = 0;

beforeAll(async () => {
  banco = await iniciarBancoDeTeste();
}, 120_000);
afterAll(async () => {
  await banco?.encerrar();
});
beforeEach(() => {
  agent = new MockAgent();
  agent.disableNetConnect();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  await agent.close();
});

function montar(tamanhoMaxBytes = 1024 * 1024): FastifyInstance {
  app = buildApp({
    db: banco.db,
    arquivo: {
      tamanhoMaxBytes,
      timeoutMs: 5_000,
      fetchFn: (url, init) => undiciFetch(url, { ...init, dispatcher: agent }),
    },
  });
  return app;
}

async function criarDocumento(nome = "Edital nº 5 — anexo.pdf"): Promise<string> {
  sequencia += 1;
  const edital = await banco.db.edital.create({
    data: {
      pncpId: `doc-${sequencia}`,
      portalOrigem: "PNCP",
      linkOrigem: "https://pncp.test",
      orgao: "Órgão",
      objeto: "Objeto",
      modalidade: "Pregão",
      uf: "SP",
      dataPublicacao: new Date("2026-12-03T00:00:00Z"),
      documentos: { create: [{ urlOrigem: `${ORIGEM}/arquivo-${sequencia}.pdf`, nome }] },
    },
    include: { documentos: true },
  });
  return edital.documentos[0]!.id;
}

const caminho = () => `/arquivo-${sequencia}.pdf`;

describe("GET /documentos/:id/arquivo", () => {
  it("repassa o PDF inline, sem guardar nada, com o nome do arquivo no cabeçalho", async () => {
    const id = await criarDocumento();
    agent.get(ORIGEM).intercept({ path: caminho() }).reply(200, PDF);

    const res = await montar().inject({ url: `/documentos/${id}/arquivo` });

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toMatch(/^inline;/);
    expect(res.headers["content-disposition"]).toContain(encodeURIComponent("Edital nº 5 — anexo.pdf"));
    expect(res.rawPayload.equals(PDF)).toBe(true);
  });

  it("responde 404 para documento que não existe ou id que não é UUID", async () => {
    montar();
    for (const id of ["019b0000-0000-7000-8000-000000000000", "abc"]) {
      expect((await app!.inject({ url: `/documentos/${id}/arquivo` })).statusCode).toBe(404);
    }
  });

  it.each([404, 500, 503])("responde 502 quando o portal responde HTTP %i", async (status) => {
    const id = await criarDocumento();
    agent.get(ORIGEM).intercept({ path: caminho() }).reply(status, "erro");

    const res = await montar().inject({ url: `/documentos/${id}/arquivo` });

    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ erro: "portal_indisponivel" });
  });

  it("responde 502 quando a rede falha", async () => {
    const id = await criarDocumento();
    agent.get(ORIGEM).intercept({ path: caminho() }).replyWithError(new Error("conexão recusada"));

    expect((await montar().inject({ url: `/documentos/${id}/arquivo` })).statusCode).toBe(502);
  });

  it("recusa com 502 o arquivo que declara tamanho acima do limite, sem baixá-lo", async () => {
    const id = await criarDocumento();
    agent
      .get(ORIGEM)
      .intercept({ path: caminho() })
      .reply(200, PDF, { headers: { "content-length": "4096" } });

    const res = await montar(1024).inject({ url: `/documentos/${id}/arquivo` });

    expect(res.statusCode).toBe(502);
  });

  it("corta o download que passa do limite sem avisar o tamanho (a conexão cai, o arquivo não chega inteiro)", async () => {
    const id = await criarDocumento();
    const grande = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(8 * 1024, 1)]);
    agent.get(ORIGEM).intercept({ path: caminho() }).reply(200, grande);

    const aplicacao = montar(2048);
    const endereco = await aplicacao.listen({ port: 0, host: "127.0.0.1" });
    const recebido = await fetch(`${endereco}/documentos/${id}/arquivo`)
      .then(async (r) => (await r.arrayBuffer()).byteLength)
      .catch(() => 0);

    expect(recebido).toBeLessThan(grande.length);
  });
});
