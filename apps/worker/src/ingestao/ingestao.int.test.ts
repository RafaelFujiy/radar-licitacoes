import { readFileSync } from "node:fs";
import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import { JOB_BUSCAR_EDITAIS_DO_DIA } from "@radar/shared";
import type { Worker } from "bullmq";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { MockAgent, fetch as undiciFetch } from "undici";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  criarFilas,
  ID_AGENDADOR_INGESTAO,
  registrarAgendamentoIngestao,
  type Filas,
  type OpcoesIngestaoFila,
} from "../filas/filas.js";
import { opcoesRedis } from "../filas/redis.js";
import { PncpCliente } from "../pncp/cliente.js";
import { PaginaContratacoesSchema, type Contratacao } from "../pncp/schemas.js";
import { ingerirPeriodo, type DepsIngestao } from "./ingerir.js";
import { criarWorkerIngestao } from "./worker.js";

const ORIGEM = "https://pncp.test";
const fixture = PaginaContratacoesSchema.parse(
  JSON.parse(readFileSync(new URL("../pncp/__fixtures__/contratacoes.json", import.meta.url), "utf8")),
);
const [fixA, fixB] = fixture.data;
if (!fixA || !fixB) throw new Error("fixture deve ter 2 contratações");

const dia = new Date("2026-12-03T00:00:00Z");
const opcoesFila: OpcoesIngestaoFila = { cron: "0 6 * * *", tz: "America/Sao_Paulo", tentativas: 2, backoffMs: 300 };

let banco: BancoDeTeste;
let redis: StartedTestContainer;
let conexao: ReturnType<typeof opcoesRedis>;
let filas: Filas;
let agent: MockAgent;
let pncpFora: boolean;
let contratacoes: Contratacao[];
let arquivosPor: Record<number, { titulo: string; url: string; statusAtivo?: boolean }[]>;
let falhaNoEdital: number | null;
const logs: { nivel: string; msg: string }[] = [];

function arquivo(sequencial: number, titulo: string, url: string, statusAtivo = true) {
  return {
    sequencialDocumento: sequencial,
    titulo,
    url,
    statusAtivo,
    tipoDocumentoId: 2,
    tipoDocumentoNome: "Edital",
    dataPublicacaoPncp: "2026-12-03T04:00:00",
  };
}

/** PNCP falso: o MockAgent responde por caminho; `pncpFora` simula a queda e `falhaNoEdital` derruba um edital só. */
function montarPncp(): void {
  agent = new MockAgent();
  agent.disableNetConnect();
  const pool = agent.get(ORIGEM);
  pool
    .intercept({ path: (p) => p.startsWith("/api/consulta/v1/contratacoes/publicacao") })
    .reply(() => ({
      statusCode: 200,
      data: {
        data: contratacoes,
        totalRegistros: contratacoes.length,
        totalPaginas: 1,
        numeroPagina: 1,
        paginasRestantes: 0,
      },
    }))
    .persist();
  pool
    .intercept({ path: (p) => /\/arquivos$/.test(p) })
    .reply((req) => {
      const sequencial = Number(/compras\/\d+\/(\d+)\/arquivos/.exec(req.path)?.[1]);
      if (sequencial === falhaNoEdital) return { statusCode: 400, data: "edital com problema" };
      const lista = arquivosPor[sequencial] ?? [];
      return {
        statusCode: 200,
        data: lista.map((a, i) => arquivo(i + 1, a.titulo, a.url, a.statusAtivo ?? true)),
      };
    })
    .persist();
}

function criarPncp(): PncpCliente {
  return new PncpCliente({
    consultaUrl: `${ORIGEM}/api/consulta`,
    apiUrl: `${ORIGEM}/pncp-api`,
    uf: "SP",
    modalidade: 6,
    tentativas: 1,
    timeoutMs: 5_000,
    esperar: () => Promise.resolve(),
    fetchFn: async (url, init) => {
      if (pncpFora) return new Response("fora", { status: 503 });
      return await undiciFetch(url, { ...init, dispatcher: agent });
    },
  });
}

function deps(): DepsIngestao {
  return {
    db: banco.db,
    pncp: criarPncp(),
    filaDocumentos: filas.documentos,
    log: (nivel, msg) => void logs.push({ nivel, msg }),
  };
}

async function contagens() {
  const [editais, documentos, jobs] = await Promise.all([
    banco.db.edital.count(),
    banco.db.documento.count(),
    filas.documentos.getJobCountByTypes("waiting", "active", "delayed", "completed"),
  ]);
  return { editais, documentos, jobs };
}

async function estadoDoJob(id: string | undefined): Promise<string | undefined> {
  return (await filas.ingestao.getJob(id ?? ""))?.getState();
}

async function esperarAte(condicao: () => Promise<boolean>, ms = 15_000): Promise<void> {
  await vi.waitFor(async () => expect(await condicao()).toBe(true), { timeout: ms, interval: 50 });
}

beforeAll(async () => {
  [banco, redis] = await Promise.all([
    iniciarBancoDeTeste(),
    new GenericContainer("redis:7-alpine")
      .withExposedPorts(6379)
      .withWaitStrategy(Wait.forLogMessage("Ready to accept connections"))
      .start(),
  ]);
  conexao = opcoesRedis(`redis://${redis.getHost()}:${redis.getMappedPort(6379)}`);
}, 180_000);

afterAll(async () => {
  await banco?.encerrar();
  await redis?.stop();
});

beforeEach(async () => {
  contratacoes = [fixA, fixB];
  arquivosPor = {
    3254: [
      { titulo: "EDITAL.pdf", url: `${ORIGEM}/a/1` },
      { titulo: "TR.pdf", url: `${ORIGEM}/a/2` },
      { titulo: "inativo.pdf", url: `${ORIGEM}/a/3`, statusAtivo: false },
    ],
    2363: [{ titulo: "EDITAL.pdf", url: `${ORIGEM}/b/1` }],
  };
  pncpFora = false;
  falhaNoEdital = null;
  logs.length = 0;
  await banco.db.documento.deleteMany();
  await banco.db.edital.deleteMany();
  filas = criarFilas(conexao, opcoesFila);
  await Promise.all([filas.ingestao.obliterate({ force: true }), filas.documentos.obliterate({ force: true })]);
  montarPncp();
});

afterEach(async () => {
  await Promise.all([filas.ingestao.close(), filas.documentos.close()]);
  await agent.close();
});

describe("ingestão diária (Postgres e Redis reais, PNCP falso)", () => {
  it("grava editais e documentos ativos e enfileira um download por documento", async () => {
    const resumo = await ingerirPeriodo(dia, dia, deps());

    expect(resumo).toEqual({ editais: 2, documentos: 3, enfileirados: 3, falhas: 0 });
    expect(await contagens()).toEqual({ editais: 2, documentos: 3, jobs: 3 });
    const docs = await banco.db.documento.findMany();
    for (const d of docs) expect(await filas.documentos.getJob(d.id)).toBeDefined();
  });

  it("não muda as contagens de editais, documentos e jobs quando a ingestão roda duas vezes no mesmo dia", async () => {
    await ingerirPeriodo(dia, dia, deps());
    const antes = await contagens();

    await ingerirPeriodo(dia, dia, deps());

    expect(await contagens()).toEqual(antes);
    expect(antes).toEqual({ editais: 2, documentos: 3, jobs: 3 });
  });

  it("atualiza os campos de um edital que mudou no PNCP", async () => {
    await ingerirPeriodo(dia, dia, deps());
    contratacoes = [{ ...fixA, objetoCompra: "Objeto corrigido pelo órgão", valorTotalEstimado: 1234.56 }, fixB];
    arquivosPor[3254] = [...(arquivosPor[3254] ?? []), { titulo: "ERRATA.pdf", url: `${ORIGEM}/a/4` }];

    await ingerirPeriodo(dia, dia, deps());

    const edital = await banco.db.edital.findUniqueOrThrow({ where: { pncpId: fixA.numeroControlePNCP } });
    expect(edital.objeto).toBe("Objeto corrigido pelo órgão");
    expect(edital.valorEstimadoCentavos).toBe(123456n);
    expect(await contagens()).toEqual({ editais: 2, documentos: 4, jobs: 4 }); // só o anexo novo é novo
  });

  it("não impede os demais editais quando um deles falha", async () => {
    falhaNoEdital = 3254;

    const resumo = await ingerirPeriodo(dia, dia, deps());

    expect(resumo).toMatchObject({ editais: 1, documentos: 1, falhas: 1 });
    expect(await banco.db.edital.findMany({ select: { pncpId: true } })).toEqual([{ pncpId: fixB.numeroControlePNCP }]);
    expect(logs.some((l) => l.nivel === "error" && l.msg.includes("falha ao ingerir edital"))).toBe(true);
  });

  it("falha quando todos os editais falham (PNCP fora no meio do lote)", async () => {
    contratacoes = [fixA];
    falhaNoEdital = 3254;
    await expect(ingerirPeriodo(dia, dia, deps())).rejects.toThrow(/Todos os editais/);
  });

  it("recupera na rodada seguinte o download que não chegou a ser enfileirado", async () => {
    await ingerirPeriodo(dia, dia, deps());
    await filas.documentos.obliterate({ force: true }); // como se o Redis tivesse perdido os jobs

    await ingerirPeriodo(dia, dia, deps());

    expect((await contagens()).jobs).toBe(3);
  });
});

describe("worker da fila ingestao", { timeout: 30_000 }, () => {
  let worker: Worker | undefined;
  afterEach(async () => {
    await worker?.close();
    worker = undefined;
  });

  it("falha com o PNCP fora do ar, fica para nova tentativa com o worker de pé, e conclui quando o PNCP volta", async () => {
    pncpFora = true;
    worker = criarWorkerIngestao(conexao, deps(), "America/Sao_Paulo");
    await worker.waitUntilReady();
    const job = await filas.ingestao.add(JOB_BUSCAR_EDITAIS_DO_DIA, {});

    await esperarAte(async () => (await filas.ingestao.getJob(job.id ?? ""))?.attemptsMade === 1);
    // reagendado com backoff, não perdido
    await esperarAte(async () => (await estadoDoJob(job.id)) === "delayed");
    expect(worker.isRunning()).toBe(true);
    expect(await contagens()).toMatchObject({ editais: 0 });

    pncpFora = false;
    await esperarAte(async () => (await estadoDoJob(job.id)) === "completed");
    expect(await contagens()).toEqual({ editais: 2, documentos: 3, jobs: 3 });
    expect(worker.isRunning()).toBe(true);
  });

  it("marca o job como falho de vez depois de esgotar as tentativas, sem derrubar o worker", async () => {
    pncpFora = true;
    worker = criarWorkerIngestao(conexao, deps(), "America/Sao_Paulo");
    await worker.waitUntilReady();
    const job = await filas.ingestao.add(JOB_BUSCAR_EDITAIS_DO_DIA, {});

    await esperarAte(async () => (await estadoDoJob(job.id)) === "failed");

    expect(worker.isRunning()).toBe(true);
  });
});

describe("agendamento", () => {
  it("registra um único job repetível às 06:00 de São Paulo, mesmo registrando duas vezes", async () => {
    await registrarAgendamentoIngestao(filas.ingestao, opcoesFila);
    await registrarAgendamentoIngestao(filas.ingestao, opcoesFila);

    const agendadores = await filas.ingestao.getJobSchedulers();
    expect(agendadores).toHaveLength(1);
    expect(agendadores[0]).toMatchObject({ key: ID_AGENDADOR_INGESTAO, pattern: "0 6 * * *", tz: "America/Sao_Paulo" });
    const proximo = new Date(agendadores[0]?.next ?? 0);
    // 06:00 em Brasília (UTC-3) = 09:00 UTC
    expect(proximo.getUTCHours()).toBe(9);
    expect(proximo.getUTCMinutes()).toBe(0);
  });
});
