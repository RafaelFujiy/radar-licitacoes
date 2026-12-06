import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import type { Worker } from "bullmq";
import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers";
import { MockAgent, fetch as undiciFetch } from "undici";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { criarFilas, enfileirarDownload, type Filas } from "../filas/filas.js";
import { opcoesRedis } from "../filas/redis.js";
import { type DepsProcessar, processarDocumento } from "./processar.js";
import { paragrafo, pdfComTexto, pdfCorrompido, pdfEscaneado, zip } from "./testes/pdfs.js";
import { criarWorkerDocumentos } from "./worker.js";

const ORIGEM = "https://arquivos.test";
const TENTATIVAS = 3;

let banco: BancoDeTeste;
let redis: StartedTestContainer;
let conexao: ReturnType<typeof opcoesRedis>;
let filas: Filas;
let agent: MockAgent;
let servidorFora: boolean;
let acessos: Record<string, number>;
let arquivos: Record<string, Uint8Array>;
let tamanhoMaxBytes: number;
const logs: { nivel: string; msg: string }[] = [];

/** Servidor de arquivos falso: responde pelo caminho a partir de `arquivos`; `servidorFora` devolve 503. */
function montarServidor(): void {
  agent = new MockAgent();
  agent.disableNetConnect();
  agent
    .get(ORIGEM)
    .intercept({ path: (p) => p.startsWith("/") })
    .reply((req) => {
      acessos[req.path] = (acessos[req.path] ?? 0) + 1;
      const conteudo = arquivos[req.path];
      if (servidorFora || !conteudo) return { statusCode: servidorFora ? 503 : 404, data: "indisponível" };
      return { statusCode: 200, data: Buffer.from(conteudo) };
    })
    .persist();
}

function deps(): DepsProcessar {
  return {
    db: banco.db,
    download: {
      tamanhoMaxBytes,
      timeoutMs: 5_000,
      fetchFn: (url, init) => undiciFetch(url, { ...init, dispatcher: agent }),
    },
    minCaracteresPorPagina: 100,
    log: (nivel, msg) => void logs.push({ nivel, msg }),
  };
}

let sequencia = 0;
/** Cria um edital com um documento pendente que aponta para `caminho` no servidor falso. */
async function criarDocumento(caminho: string): Promise<string> {
  sequencia += 1;
  const edital = await banco.db.edital.create({
    data: {
      pncpId: `teste-${sequencia}`,
      portalOrigem: "PNCP",
      linkOrigem: "https://pncp.test",
      orgao: "Órgão de teste",
      objeto: "Objeto de teste",
      modalidade: "Pregão",
      uf: "SP",
      dataPublicacao: new Date("2026-12-03T00:00:00Z"),
    },
  });
  const doc = await banco.db.documento.create({
    data: { editalId: edital.id, urlOrigem: `${ORIGEM}${caminho}`, nome: caminho },
  });
  return doc.id;
}

async function estado(id: string) {
  const doc = await banco.db.documento.findUniqueOrThrow({ where: { id } });
  const paginas = await banco.db.pagina.findMany({ where: { documentoId: id }, orderBy: { numero: "asc" } });
  return { doc, paginas };
}

async function esperarFim(id: string): Promise<void> {
  await vi.waitFor(
    async () => expect(["completed", "failed"]).toContain(await (await filas.documentos.getJob(id))?.getState()),
    { timeout: 15_000, interval: 50 },
  );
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
  servidorFora = false;
  acessos = {};
  arquivos = {};
  tamanhoMaxBytes = 1024 * 1024;
  logs.length = 0;
  await banco.db.edital.deleteMany(); // cascata apaga documentos e páginas
  filas = criarFilas(
    conexao,
    { cron: "0 6 * * *", tz: "America/Sao_Paulo", tentativas: 1, backoffMs: 100 },
    { tentativas: TENTATIVAS, backoffMs: 50 },
  );
  await filas.documentos.obliterate({ force: true });
  montarServidor();
});

afterEach(async () => {
  await Promise.all([filas.ingestao.close(), filas.documentos.close()]);
  await agent.close();
});

describe("processarDocumento (Postgres real, servidor de arquivos falso)", () => {
  it("extrai o PDF até `extraido`, com hash, total de páginas e o texto de cada página", async () => {
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas"), paragrafo("seringas"), paragrafo("gaze")]);
    const id = await criarDocumento("/a.pdf");

    const r = await processarDocumento(id, deps());

    expect(r).toEqual({ resultado: "extraido", paginas: 3 });
    const { doc, paginas } = await estado(id);
    expect(doc).toMatchObject({ status: "extraido", totalPaginas: 3, motivoErro: null });
    expect(doc.hashSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(paginas.map((p) => p.numero)).toEqual([1, 2, 3]);
    expect(paginas[1]?.texto).toContain("seringas");
  });

  it("não duplica páginas ao reprocessar o mesmo documento", async () => {
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas"), paragrafo("seringas")]);
    const id = await criarDocumento("/a.pdf");

    await processarDocumento(id, deps());
    await processarDocumento(id, deps());
    await processarDocumento(id, deps());

    const { doc, paginas } = await estado(id);
    expect(doc.status).toBe("extraido");
    expect(paginas).toHaveLength(2);
  });

  it("copia as páginas de outro edital com o mesmo hash, sem extrair de novo", async () => {
    const pdf = await pdfComTexto([paragrafo("luvas"), paragrafo("seringas")]);
    arquivos["/edital-1.pdf"] = pdf;
    arquivos["/edital-2.pdf"] = pdf; // o mesmo arquivo anexado a outro edital
    const primeiro = await criarDocumento("/edital-1.pdf");
    const segundo = await criarDocumento("/edital-2.pdf");
    await processarDocumento(primeiro, deps());

    const r = await processarDocumento(segundo, deps());

    expect(r).toEqual({ resultado: "reaproveitado", paginas: 2, deDocumentoId: primeiro });
    const a = await estado(primeiro);
    const b = await estado(segundo);
    expect(b.doc).toMatchObject({ status: "extraido", totalPaginas: 2, hashSha256: a.doc.hashSha256 });
    expect(b.paginas.map((p) => p.texto)).toEqual(a.paginas.map((p) => p.texto));
    expect(b.paginas.map((p) => p.id)).not.toEqual(a.paginas.map((p) => p.id)); // linhas próprias
    expect(logs.some((l) => l.msg.includes("reaproveitado"))).toBe(true);
  });

  it("apaga as páginas junto com o documento (cascata)", async () => {
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas")]);
    const id = await criarDocumento("/a.pdf");
    await processarDocumento(id, deps());

    await banco.db.documento.delete({ where: { id } });

    expect(await banco.db.pagina.count({ where: { documentoId: id } })).toBe(0);
  });
});

describe("worker da fila documentos (Postgres e Redis reais)", { timeout: 30_000 }, () => {
  let worker: Worker | undefined;
  afterEach(async () => {
    await worker?.close();
    worker = undefined;
  });

  async function rodar(id: string) {
    worker = criarWorkerDocumentos(conexao, deps(), { concorrencia: 4 });
    await worker.waitUntilReady();
    await enfileirarDownload(filas.documentos, id);
    await esperarFim(id);
    return await filas.documentos.getJob(id);
  }

  it("conclui o job completo: pendente → extraido com as páginas", async () => {
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas"), paragrafo("seringas")]);
    const id = await criarDocumento("/a.pdf");

    const job = await rodar(id);

    expect(await job?.getState()).toBe("completed");
    const { doc, paginas } = await estado(id);
    expect(doc.status).toBe("extraido");
    expect(paginas).toHaveLength(2);
  });

  it.each([
    ["ZIP/DOCX", "FORMATO_NAO_SUPORTADO", () => zip()],
    ["PDF corrompido", "PDF_CORROMPIDO", () => pdfCorrompido()],
  ])("%s é erro final na hora, sem nova tentativa (%s)", async (_nome, motivo, gerar) => {
    arquivos["/x"] = gerar();
    const id = await criarDocumento("/x");

    const job = await rodar(id);

    expect(await job?.getState()).toBe("failed");
    expect(job?.attemptsMade).toBe(1);
    expect(acessos["/x"]).toBe(1);
    expect((await estado(id)).doc).toMatchObject({ status: "erro", motivoErro: motivo });
  });

  it("PDF escaneado é erro final PDF_SEM_TEXTO, sem nova tentativa, e não grava páginas", async () => {
    arquivos["/scan.pdf"] = await pdfEscaneado(2);
    const id = await criarDocumento("/scan.pdf");

    const job = await rodar(id);

    expect(job?.attemptsMade).toBe(1);
    const { doc, paginas } = await estado(id);
    expect(doc).toMatchObject({ status: "erro", motivoErro: "PDF_SEM_TEXTO", totalPaginas: 2 });
    expect(paginas).toHaveLength(0);
  });

  it("arquivo acima do limite é abortado, vira DOWNLOAD_FALHOU e não é tentado de novo", async () => {
    tamanhoMaxBytes = 2048;
    arquivos["/grande.pdf"] = Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(10_000)]);
    const id = await criarDocumento("/grande.pdf");

    const job = await rodar(id);

    expect(await job?.getState()).toBe("failed");
    expect(job?.attemptsMade).toBe(1);
    expect((await estado(id)).doc).toMatchObject({ status: "erro", motivoErro: "DOWNLOAD_FALHOU" });
  });

  it("com o servidor fora do ar tenta de novo com backoff e só marca DOWNLOAD_FALHOU quando as tentativas acabam", async () => {
    servidorFora = true;
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas")]);
    const id = await criarDocumento("/a.pdf");

    worker = criarWorkerDocumentos(conexao, deps(), { concorrencia: 4 });
    await worker.waitUntilReady();
    await enfileirarDownload(filas.documentos, id);

    // entre as tentativas o documento ainda não é erro
    await vi.waitFor(async () => expect((await filas.documentos.getJob(id))?.attemptsMade).toBeGreaterThanOrEqual(1), {
      timeout: 10_000,
      interval: 20,
    });
    await esperarFim(id);

    const job = await filas.documentos.getJob(id);
    expect(await job?.getState()).toBe("failed");
    expect(job?.attemptsMade).toBe(TENTATIVAS);
    expect(acessos["/a.pdf"]).toBe(TENTATIVAS);
    expect((await estado(id)).doc).toMatchObject({ status: "erro", motivoErro: "DOWNLOAD_FALHOU" });
    expect(worker.isRunning()).toBe(true);
  });

  it("se o servidor volta durante as tentativas, o documento é extraído e fica sem motivo de erro", async () => {
    servidorFora = true;
    arquivos["/a.pdf"] = await pdfComTexto([paragrafo("luvas")]);
    const id = await criarDocumento("/a.pdf");
    worker = criarWorkerDocumentos(conexao, deps(), { concorrencia: 4 });
    await worker.waitUntilReady();
    await enfileirarDownload(filas.documentos, id);
    await vi.waitFor(async () => expect((await filas.documentos.getJob(id))?.attemptsMade).toBeGreaterThanOrEqual(1), {
      timeout: 10_000,
      interval: 20,
    });
    servidorFora = false;

    await esperarFim(id);

    expect((await estado(id)).doc).toMatchObject({ status: "extraido", motivoErro: null });
  });

  it("ignora com erro final um payload fora do schema", async () => {
    worker = criarWorkerDocumentos(conexao, deps(), { concorrencia: 4 });
    await worker.waitUntilReady();
    const job = await filas.documentos.add(
      "baixar-documento",
      { documentoId: "nao-e-uuid" },
      {
        jobId: "ruim",
      },
    );

    await esperarFim("ruim");

    expect(await (await filas.documentos.getJob(job.id ?? ""))?.getState()).toBe("failed");
    expect(worker.isRunning()).toBe(true);
  });
});
