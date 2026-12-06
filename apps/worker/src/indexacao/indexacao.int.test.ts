import { TetoDiarioAtingidoError, criarServicoIa } from "@radar/ai";
import { criarModelosFalsos, vetorFalso } from "@radar/ai/testing";
import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import type { Queue } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OPCOES_PADRAO } from "./chunker.js";
import { vetorParaSql } from "@radar/db";
import { indexarDocumento, type DepsIndexar } from "./indexar.js";
import { solicitarIndexacao } from "./solicitar.js";

let banco: BancoDeTeste;

beforeAll(async () => {
  banco = await iniciarBancoDeTeste();
}, 120_000);
afterAll(() => banco.encerrar());
beforeEach(async () => {
  await banco.db.edital.deleteMany();
  await banco.db.usoIa.deleteMany();
});

function palavras(n: number): string {
  return Array.from({ length: n }, (_, i) => `termo${i}`).join(" ");
}

let sequencia = 0;
async function criarEdital(): Promise<string> {
  sequencia += 1;
  const edital = await banco.db.edital.create({
    data: {
      pncpId: `idx-${sequencia}`,
      portalOrigem: "PNCP",
      linkOrigem: "https://pncp.test",
      orgao: "Órgão",
      objeto: "Objeto",
      modalidade: "Pregão",
      uf: "SP",
      dataPublicacao: new Date("2026-12-03T00:00:00Z"),
    },
  });
  return edital.id;
}

/** Documento já `extraido`, com as páginas dadas. */
async function criarDocumentoExtraido(textos: string[], opcoes: { editalId?: string; hash?: string } = {}) {
  const editalId = opcoes.editalId ?? (await criarEdital());
  sequencia += 1;
  const doc = await banco.db.documento.create({
    data: {
      editalId,
      urlOrigem: `https://arquivos.test/${sequencia}.pdf`,
      nome: `${sequencia}.pdf`,
      status: "extraido",
      hashSha256: opcoes.hash ?? null,
      totalPaginas: textos.length,
    },
  });
  await banco.db.pagina.createMany({ data: textos.map((texto, i) => ({ documentoId: doc.id, numero: i + 1, texto })) });
  return doc.id;
}

function montarDeps(opcoes: { teto?: number } = {}) {
  const { modelos, embedding } = criarModelosFalsos({ provedor: "openai", nome: "text-embedding-3-small" });
  const ia = criarServicoIa({ db: banco.db, modelos, tetoDiarioMicrodolares: opcoes.teto ?? 120_000 });
  const deps: DepsIndexar = { db: banco.db, ia, chunker: OPCOES_PADRAO, loteEmbeddings: 100, log: () => undefined };
  return { deps, embedding };
}

async function contarChunks(documentoId: string): Promise<number> {
  const [linha] = await banco.db.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM chunks WHERE documento_id = ${documentoId}::uuid`;
  return Number(linha?.n);
}

describe("indexação de documento", () => {
  it("deixa o documento indexado e cada chunk com vetor e tsv", async () => {
    const id = await criarDocumentoExtraido([palavras(170), "", "Pregão para aquisição de luvas cirúrgicas."]);
    const { deps } = montarDeps();

    const r = await indexarDocumento(id, deps);

    expect(r).toMatchObject({ resultado: "indexado", chunks: 3 }); // 2 da página 1, nenhum da vazia, 1 da 3
    expect((await banco.db.documento.findUniqueOrThrow({ where: { id } })).status).toBe("indexado");
    const linhas = await banco.db.$queryRaw<
      { ordem: number; pagina: number; tokens: number; tem_vetor: boolean; dims: number; tem_tsv: boolean }[]
    >`SELECT ordem, pagina, tokens, embedding IS NOT NULL AS tem_vetor, vector_dims(embedding) AS dims,
             tsv IS NOT NULL AND length(tsv) > 0 AS tem_tsv
      FROM chunks WHERE documento_id = ${id}::uuid ORDER BY ordem`;
    expect(linhas.map((l) => l.pagina)).toEqual([1, 1, 3]);
    expect(linhas.map((l) => l.ordem)).toEqual([0, 1, 2]);
    for (const l of linhas) expect(l).toMatchObject({ tem_vetor: true, dims: 1536, tem_tsv: true });
    // a busca textual em português acha "luvas" e "luva" pelo mesmo radical
    const achados = await banco.db.$queryRaw<{ pagina: number }[]>`
      SELECT pagina FROM chunks WHERE documento_id = ${id}::uuid AND tsv @@ plainto_tsquery('portuguese', 'luva cirúrgica')`;
    expect(achados).toEqual([{ pagina: 3 }]);
  });

  it("rodar duas vezes não muda o número de chunks", async () => {
    const id = await criarDocumentoExtraido([palavras(900)]);
    const { deps } = montarDeps();
    const primeira = await indexarDocumento(id, deps);
    const antes = await contarChunks(id);

    // volta o status para reindexar à força
    await banco.db.documento.update({ where: { id }, data: { status: "extraido" } });
    const segunda = await indexarDocumento(id, deps);

    expect(primeira).toMatchObject({ resultado: "indexado" });
    expect(segunda).toMatchObject({ resultado: "indexado" });
    expect(await contarChunks(id)).toBe(antes);
    expect(antes).toBeGreaterThan(1);
  });

  it("documento já indexado é ignorado, sem chamar o embedding", async () => {
    const id = await criarDocumentoExtraido(["texto qualquer"]);
    const { deps, embedding } = montarDeps();
    await indexarDocumento(id, deps);
    const chamadas = embedding.doEmbedCalls.length;

    expect(await indexarDocumento(id, deps)).toEqual({ resultado: "ignorado", motivo: "status-nao-extraido" });
    expect(embedding.doEmbedCalls.length).toBe(chamadas);
  });

  it("copia os chunks de outro documento com o mesmo hash, sem chamar o embedding", async () => {
    const hash = "a".repeat(64);
    const original = await criarDocumentoExtraido([palavras(600), "segunda página"], { hash });
    const gemeo = await criarDocumentoExtraido([palavras(600), "segunda página"], { hash });
    const { deps, embedding } = montarDeps();
    await indexarDocumento(original, deps);
    const chamadas = embedding.doEmbedCalls.length;
    const usos = await banco.db.usoIa.count();

    const r = await indexarDocumento(gemeo, deps);

    expect(r).toMatchObject({ resultado: "copiado", deDocumentoId: original });
    expect(embedding.doEmbedCalls.length).toBe(chamadas);
    expect(await banco.db.usoIa.count()).toBe(usos);
    expect((await banco.db.documento.findUniqueOrThrow({ where: { id: gemeo } })).status).toBe("indexado");
    expect(await contarChunks(gemeo)).toBe(await contarChunks(original));
    const [sem] = await banco.db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM chunks WHERE documento_id = ${gemeo}::uuid AND (embedding IS NULL OR tsv IS NULL)`;
    expect(Number(sem?.n)).toBe(0);
  });

  it("teto atingido mantém o documento extraido e sem chunks", async () => {
    const id = await criarDocumentoExtraido([palavras(100)]);
    await banco.db.usoIa.create({
      data: {
        operacao: "embedding",
        provedor: "openai",
        modelo: "text-embedding-3-small",
        tokensEntrada: 1,
        tokensSaida: 0,
        custoMicrodolares: 500n,
      },
    });
    const { deps, embedding } = montarDeps({ teto: 500 });

    await expect(indexarDocumento(id, deps)).rejects.toBeInstanceOf(TetoDiarioAtingidoError);

    expect((await banco.db.documento.findUniqueOrThrow({ where: { id } })).status).toBe("extraido");
    expect(await contarChunks(id)).toBe(0);
    expect(embedding.doEmbedCalls.length).toBe(0);
  });

  it("registra o uso do embedding em uso_ia e chama em lotes", async () => {
    const id = await criarDocumentoExtraido([palavras(2500)]);
    const { deps, embedding } = montarDeps();
    const r = await indexarDocumento(id, { ...deps, loteEmbeddings: 3 });
    if (r.resultado !== "indexado") throw new Error("esperava indexado");

    expect(embedding.doEmbedCalls.length).toBe(Math.ceil(r.chunks / 3));
    expect(await banco.db.usoIa.count({ where: { operacao: "embedding" } })).toBe(embedding.doEmbedCalls.length);
  });
});

describe("busca por vizinho mais próximo", () => {
  it("devolve primeiro o chunk cujo vetor é o mais próximo (cosseno) e usa o índice HNSW", async () => {
    const id = await criarDocumentoExtraido(["a"]);
    const unitario = (i: number): number[] => Array.from({ length: 1536 }, (_, d) => (d === i ? 1 : 0));
    const alvos = [0, 1, 2, 3];
    for (const [ordem, eixo] of alvos.entries()) {
      await banco.db.$executeRaw`
        INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
        VALUES (gen_random_uuid(), ${id}::uuid, 1, ${ordem + 10}, ${`eixo ${eixo}`}, 1, ${vetorParaSql(unitario(eixo))}::vector)`;
    }
    // consulta mais perto do eixo 2 (com um pouco do eixo 1)
    const consulta = unitario(2).map((v, d) => (d === 1 ? 0.2 : v));

    const vizinhos = await banco.db.$queryRaw<{ conteudo: string }[]>`
      SELECT conteudo FROM chunks WHERE documento_id = ${id}::uuid
      ORDER BY embedding <=> ${vetorParaSql(consulta)}::vector LIMIT 2`;
    expect(vizinhos.map((v) => v.conteudo)).toEqual(["eixo 2", "eixo 1"]);

    // o planejador só usa o HNSW com poucas linhas se o scan sequencial for desencorajado
    const plano = await banco.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      return tx.$queryRaw<{ "QUERY PLAN": string }[]>`
        EXPLAIN SELECT id FROM chunks ORDER BY embedding <=> ${vetorParaSql(consulta)}::vector LIMIT 2`;
    });
    expect(plano.map((l) => l["QUERY PLAN"]).join("\n")).toContain("chunks_embedding_hnsw_idx");
    expect(vetorFalso("x")).toHaveLength(1536);
  });
});

describe("busca textual", () => {
  it("usa o índice GIN do tsv numa consulta websearch_to_tsquery em português", async () => {
    const id = await criarDocumentoExtraido(["Aquisição de luvas cirúrgicas descartáveis"]);
    const { deps } = montarDeps();
    await indexarDocumento(id, deps);

    const achados = await banco.db.$queryRaw<{ conteudo: string }[]>`
      SELECT conteudo FROM chunks WHERE tsv @@ websearch_to_tsquery('portuguese', 'luva cirúrgica -sapato')`;
    expect(achados).toHaveLength(1);

    // com poucas linhas o planejador preferiria o scan sequencial: desencorajamos para provar que o índice serve
    const plano = await banco.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL enable_seqscan = off");
      return tx.$queryRaw<{ "QUERY PLAN": string }[]>`
        EXPLAIN SELECT id FROM chunks WHERE tsv @@ websearch_to_tsquery('portuguese', 'luva cirúrgica')`;
    });
    expect(plano.map((l) => l["QUERY PLAN"]).join("\n")).toContain("chunks_tsv_idx");
  });
});

describe("solicitarIndexacao", () => {
  it("enfileira só os documentos extraido do edital, com o id do documento como jobId", async () => {
    const editalId = await criarEdital();
    const a = await criarDocumentoExtraido(["a"], { editalId });
    const b = await criarDocumentoExtraido(["b"], { editalId });
    await banco.db.documento.create({
      data: { editalId, urlOrigem: "https://arquivos.test/pendente.pdf", nome: "p", status: "pendente" },
    });
    const outro = await criarDocumentoExtraido(["c"]); // de outro edital
    const add = vi.fn<(nome: string, dados: { documentoId: string }, opcoes: { jobId: string }) => Promise<void>>();
    add.mockResolvedValue(undefined);
    const fila = { add } as unknown as Queue<{ documentoId: string }>;

    const ids = await solicitarIndexacao(editalId, { db: banco.db, fila });

    expect(new Set(ids)).toEqual(new Set([a, b]));
    expect(ids).not.toContain(outro);
    expect(add).toHaveBeenCalledTimes(2);
    for (const [nome, dados, opcoes] of add.mock.calls) {
      expect(nome).toBe("indexar-documento");
      expect(opcoes).toEqual({ jobId: dados.documentoId });
    }
  });
});
