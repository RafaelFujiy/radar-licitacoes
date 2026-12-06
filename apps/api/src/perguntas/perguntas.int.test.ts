import { Writable } from "node:stream";
import { MODELO_CHAT_ANTHROPIC, criarServicoIa } from "@radar/ai";
import { criarModelosFalsos, vetorFalso } from "@radar/ai/testing";
import { vetorParaSql } from "@radar/db";
import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import { criarFilaIndexacao, opcoesRedis } from "@radar/filas";
import {
  EditalNaoProntoResponseSchema,
  SemDocumentosLegiveisResponseSchema,
  type MotivoErro,
  ErroPerguntaResponseSchema,
  JOB_INDEXAR_DOCUMENTO,
  type IndexarDocumentoJob,
  PerguntarEditalResponseSchema,
} from "@radar/shared";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import type { Queue } from "bullmq";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { carregarPrompt, PROMPT_VERSAO } from "./prompt.js";

let banco: BancoDeTeste;
let redis: StartedRedisContainer;
let fila: Queue<IndexarDocumentoJob>;
let logs: string[];
let app: FastifyInstance | undefined;

beforeAll(async () => {
  [banco, redis] = await Promise.all([iniciarBancoDeTeste(), new RedisContainer("redis:7-alpine").start()]);
  fila = criarFilaIndexacao(opcoesRedis(redis.getConnectionUrl()));
}, 120_000);

afterAll(async () => {
  await fila?.close();
  await Promise.all([banco?.encerrar(), redis?.stop()]);
});

beforeEach(async () => {
  logs = [];
  await banco.db.edital.deleteMany();
  await banco.db.usoIa.deleteMany();
  await fila.obliterate({ force: true });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface OpcoesApp {
  texto?: string;
  tetoMicrodolares?: number;
  falhaDoChat?: Error;
}

/** API com IA falsa (preço do Haiku, para o custo não ser zero) e logs capturados em `logs`. */
function montarApp(opcoes: OpcoesApp = {}): FastifyInstance {
  const { modelos, chat } = criarModelosFalsos({
    provedor: "anthropic",
    nome: MODELO_CHAT_ANTHROPIC,
    textoResposta: opcoes.texto ?? "resposta falsa",
    tokensEntrada: 1000,
    tokensSaida: 200,
  });
  if (opcoes.falhaDoChat) {
    const erro = opcoes.falhaDoChat;
    chat.doGenerate = () => Promise.reject(erro);
  }
  const ia = criarServicoIa({
    db: banco.db,
    modelos,
    tetoDiarioMicrodolares: opcoes.tetoMicrodolares ?? 120_000,
  });
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      logs.push(chunk.toString());
      cb();
    },
  });
  app = buildApp({
    db: banco.db,
    logger: { level: "info", stream },
    perguntas: { ia, filaIndexacao: fila, prompt: carregarPrompt("responder-edital", PROMPT_VERSAO) },
  });
  return app;
}

let sequencia = 0;
type DocSemente = { status: "pendente" | "baixado" | "extraido" | "erro"; motivoErro?: MotivoErro };

async function criarEdital(
  chunks: { pagina: number; conteudo: string }[] = [],
  docs: DocSemente[] = [{ status: "extraido" }],
): Promise<{ editalId: string; documentoId: string }> {
  sequencia += 1;
  const edital = await banco.db.edital.create({
    data: {
      pncpId: `perg-${sequencia}`,
      portalOrigem: "PNCP",
      linkOrigem: "https://pncp.test",
      orgao: "Órgão",
      objeto: "Objeto",
      modalidade: "Pregão",
      uf: "SP",
      dataPublicacao: new Date("2026-12-03T00:00:00Z"),
      documentos: {
        create: (chunks.length > 0 ? [{ status: "indexado" as const }] : docs).map((d, i) => ({
          urlOrigem: `https://arquivos.test/${sequencia}-${i}.pdf`,
          nome: `${sequencia}-${i}.pdf`,
          status: d.status,
          ...("motivoErro" in d && d.motivoErro ? { motivoErro: d.motivoErro } : {}),
        })),
      },
    },
    include: { documentos: true },
  });
  const documentoId = edital.documentos[0]?.id ?? "";
  for (const [ordem, c] of chunks.entries()) {
    await banco.db.$executeRaw`
      INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
      VALUES (gen_random_uuid(), ${documentoId}::uuid, ${c.pagina}, ${ordem}, ${c.conteudo}, 10,
        ${vetorParaSql(vetorFalso(c.conteudo))}::vector)`;
  }
  return { editalId: edital.id, documentoId };
}

const CHUNKS = [
  { pagina: 3, conteudo: "O prazo de entrega é de dez dias corridos contados da ordem de fornecimento." },
  { pagina: 4, conteudo: "A licitante deverá apresentar amostra do item classificado em primeiro lugar." },
  { pagina: 12, conteudo: "As propostas serão abertas em sessão pública na data do preâmbulo." },
];

async function perguntar(editalId: string, corpo: unknown) {
  return app!.inject({ method: "POST", url: `/editais/${editalId}/perguntas`, payload: corpo as object });
}

describe("POST /editais/:id/perguntas", () => {
  it("responde com as citações das páginas que estavam nos trechos", async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ texto: "O prazo é de dez dias [p. 3]. Exige amostra [pp. 4]." });

    const res = await perguntar(editalId, { pergunta: "  Qual o prazo de entrega?  " });

    expect(res.statusCode).toBe(200);
    const corpo = PerguntarEditalResponseSchema.parse(res.json());
    expect(corpo.resposta).toBe("O prazo é de dez dias [p. 3]. Exige amostra [p. 4].");
    expect(corpo.citacoes.map((c) => c.pagina)).toEqual([3, 4]);
    expect(corpo.citacoes[0]?.trecho).toBe(CHUNKS[0]!.conteudo);
  });

  it("remove a citação de página que não estava nos trechos", async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ texto: "O prazo é de dez dias [p. 3]. A multa é de 10% [p. 77]." });

    const corpo = PerguntarEditalResponseSchema.parse(
      (await perguntar(editalId, { pergunta: "prazo e multa?" })).json(),
    );

    expect(corpo.resposta).toBe("O prazo é de dez dias [p. 3]. A multa é de 10%.");
    expect(corpo.citacoes.map((c) => c.pagina)).toEqual([3]);
  });

  it('devolve "não encontrei no edital" sem citações', async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ texto: "Não encontrei no edital." });

    const corpo = PerguntarEditalResponseSchema.parse(
      (await perguntar(editalId, { pergunta: "qual a garantia?" })).json(),
    );

    expect(corpo).toMatchObject({ resposta: "não encontrei no edital", citacoes: [] });
  });

  it("grava a conversa com tokens, custo (embedding + chat), citações e versão do prompt", async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ texto: "Dez dias [p. 3]." });

    const corpo = PerguntarEditalResponseSchema.parse(
      (await perguntar(editalId, { pergunta: "qual o prazo?" })).json(),
    );

    const [linha] = await banco.db.pergunta.findMany();
    expect(linha).toMatchObject({
      editalId,
      pergunta: "qual o prazo?",
      resposta: "Dez dias [p. 3].",
      tokensEntrada: 1000,
      tokensSaida: 200,
      promptVersao: "v1",
    });
    expect(linha?.citacoes).toEqual([
      { pagina: 3, chunkId: expect.any(String) as string, trecho: CHUNKS[0]!.conteudo },
    ]);
    // O custo é o que o serviço de IA registrou em `uso_ia`: a busca (embedding) mais a resposta.
    const usos = await banco.db.usoIa.findMany({ orderBy: { criadoEm: "asc" } });
    expect(usos.map((u) => u.operacao).sort()).toEqual(["embedding", "resposta"]);
    const soma = usos.reduce((total, u) => total + u.custoMicrodolares, 0n);
    expect(soma).toBeGreaterThan(0n);
    expect(linha?.custoMicrodolares).toBe(soma);
    expect(corpo.custo).toEqual({ microdolares: soma.toString(), tokensEntrada: 1000, tokensSaida: 200 });
  });

  it.each([
    ["curta", "oi"],
    ["só espaços", "     "],
    ["longa", "a".repeat(501)],
    ["ausente", undefined],
  ])("responde 400 para pergunta %s", async (_nome, pergunta) => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp();

    const res = await perguntar(editalId, pergunta === undefined ? {} : { pergunta });

    expect(res.statusCode).toBe(400);
    expect(ErroPerguntaResponseSchema.parse(res.json()).erro).toBe("pergunta_invalida");
    expect(await banco.db.usoIa.count()).toBe(0);
  });

  it("responde 404 para edital que não existe", async () => {
    montarApp();

    const res = await perguntar("019b0000-0000-7000-8000-000000000000", { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(404);
    expect(ErroPerguntaResponseSchema.parse(res.json()).erro).toBe("edital_nao_encontrado");
  });

  it("responde 409 indexando e enfileira a indexação quando só há documento extraído", async () => {
    const { editalId, documentoId } = await criarEdital();
    montarApp();

    const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(409);
    expect(EditalNaoProntoResponseSchema.parse(res.json())).toEqual({ status: "indexando" });
    const job = await fila.getJob(documentoId);
    expect(job?.name).toBe(JOB_INDEXAR_DOCUMENTO);
    expect(job?.data).toEqual({ documentoId });
    expect(await banco.db.usoIa.count()).toBe(0);
    expect(await banco.db.pergunta.count()).toBe(0);
  });

  it.each([["pendente"], ["baixado"]] as const)(
    "responde 409 processando, sem enfileirar, quando o documento está %s",
    async (status) => {
      const { editalId } = await criarEdital([], [{ status }]);
      montarApp();

      const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

      expect(res.statusCode).toBe(409);
      expect(EditalNaoProntoResponseSchema.parse(res.json())).toEqual({ status: "processando" });
      expect(await fila.getJobCounts("waiting", "active", "delayed")).toEqual({ waiting: 0, active: 0, delayed: 0 });
    },
  );

  it("responde 422 com os motivos distintos quando todos os documentos estão em erro", async () => {
    const { editalId } = await criarEdital(
      [],
      [
        { status: "erro", motivoErro: "PDF_SEM_TEXTO" },
        { status: "erro", motivoErro: "FORMATO_NAO_SUPORTADO" },
        { status: "erro", motivoErro: "PDF_SEM_TEXTO" },
      ],
    );
    montarApp();

    const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(422);
    const corpo = SemDocumentosLegiveisResponseSchema.parse(res.json());
    expect([...corpo.motivos].sort()).toEqual(["FORMATO_NAO_SUPORTADO", "PDF_SEM_TEXTO"]);
    expect(corpo.mensagem).toContain("portal");
    expect(await fila.getJobCounts("waiting", "active", "delayed")).toEqual({ waiting: 0, active: 0, delayed: 0 });
  });

  it("responde 422 com motivos vazios quando o edital não tem documento nenhum", async () => {
    const { editalId } = await criarEdital([], []);
    montarApp();

    const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(422);
    expect(SemDocumentosLegiveisResponseSchema.parse(res.json())).toMatchObject({
      erro: "sem_documentos_legiveis",
      motivos: [],
    });
  });

  it("responde 429 quando o teto diário foi atingido, sem chamar o provedor", async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ tetoMicrodolares: 0 });

    const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(429);
    expect(ErroPerguntaResponseSchema.parse(res.json()).erro).toBe("teto_diario_atingido");
    expect(await banco.db.pergunta.count()).toBe(0);
  });

  it("responde 502 genérico quando o provedor falha, sem vazar detalhe nem chave no corpo ou no log", async () => {
    const { editalId } = await criarEdital(CHUNKS);
    montarApp({ falhaDoChat: new Error("401 invalid x-api-key sk-ant-api03-SEGREDO1234 prompt-secreto") });

    const res = await perguntar(editalId, { pergunta: "qual o prazo?" });

    expect(res.statusCode).toBe(502);
    expect(ErroPerguntaResponseSchema.parse(res.json()).erro).toBe("provedor_indisponivel");
    expect(res.body).not.toMatch(/sk-ant|SEGREDO|invalid x-api-key/);
    const log = logs.join("");
    expect(log).toContain("falha ao responder pergunta");
    expect(log).not.toContain("SEGREDO1234");
    expect(await banco.db.pergunta.count()).toBe(0);
  });
});
