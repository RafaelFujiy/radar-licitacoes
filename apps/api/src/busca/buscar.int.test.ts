import { TetoDiarioAtingidoError, criarServicoIa } from "@radar/ai";
import { DIMENSAO_EMBEDDING } from "@radar/ai";
import { criarModelosFalsos } from "@radar/ai/testing";
import { criarClienteDb, type PrismaClient } from "@radar/db";
import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import { TrechoEncontradoSchema } from "@radar/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buscaPorPalavra, buscarTrechos, type DepsBusca } from "./buscar.js";

let banco: BancoDeTeste;

beforeAll(async () => {
  banco = await iniciarBancoDeTeste();
}, 120_000);
afterAll(() => banco.encerrar());
/** Vetor de 1536 dimensões com peso nos eixos dados e o resto zero: eixos iguais = mesmo "assunto". */
function vetor(pesos: Record<number, number>): number[] {
  return Array.from({ length: DIMENSAO_EMBEDDING }, (_, i) => pesos[i] ?? 0);
}
const AMOSTRA = 0;
const PRAZO = 1;
const OUTRO = 2;

/** Serviço de IA falso que devolve o vetor combinado para cada pergunta (e zero para as demais). */
function iaComVetores(porPergunta: Record<string, number[]>): DepsBusca["ia"] {
  return {
    gerarEmbeddings: (textos) =>
      Promise.resolve({
        vetores: textos.map((t) => porPergunta[t] ?? vetor({ [OUTRO]: 1 })),
        tokens: textos.length,
        custoMicrodolares: 0n,
      }),
  };
}

let sequencia = 0;
async function criarEditalComDocumento(): Promise<{ editalId: string; documentoId: string }> {
  sequencia += 1;
  const edital = await banco.db.edital.create({
    data: {
      pncpId: `busca-${sequencia}`,
      portalOrigem: "PNCP",
      linkOrigem: "https://pncp.test",
      orgao: "Órgão",
      objeto: "Objeto",
      modalidade: "Pregão",
      uf: "SP",
      dataPublicacao: new Date("2026-12-03T00:00:00Z"),
      documentos: {
        create: { urlOrigem: `https://arquivos.test/${sequencia}.pdf`, nome: `${sequencia}.pdf`, status: "indexado" },
      },
    },
    include: { documentos: true },
  });
  return { editalId: edital.id, documentoId: edital.documentos[0]!.id };
}

interface ChunkSemente {
  pagina?: number;
  conteudo: string;
  vetor: number[];
}

/** Grava chunks já com vetor (o `tsv` o Postgres gera sozinho). */
async function semear(documentoId: string, chunks: ChunkSemente[], db: PrismaClient = banco.db): Promise<void> {
  const LOTE = 200;
  for (let i = 0; i < chunks.length; i += LOTE) {
    const lote = chunks.slice(i, i + LOTE);
    await db.$executeRaw`
      INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens, embedding)
      SELECT gen_random_uuid(), ${documentoId}::uuid, d.pagina, d.ordem, d.conteudo, 10, d.embedding::vector
      FROM unnest(
        ${lote.map((c) => c.pagina ?? 1)}::int[],
        ${lote.map((_, j) => i + j)}::int[],
        ${lote.map((c) => c.conteudo)}::text[],
        ${lote.map((c) => `[${c.vetor.join(",")}]`)}::text[]
      ) AS d(pagina, ordem, conteudo, embedding)`;
  }
}

const TEXTO_AMOSTRA =
  "A licitante classificada em primeiro lugar deverá apresentar amostra do item, exigida pelo edital.";
const TEXTO_PROTOTIPO =
  "O fornecedor deverá entregar um protótipo para avaliação da equipe técnica antes da homologação.";
const PERGUNTA = "exige amostra?";

/** Um edital com um trecho de cada tipo e alguns de assuntos sem relação. */
async function semearEdital(): Promise<{ editalId: string; documentoId: string }> {
  const ids = await criarEditalComDocumento();
  await semear(ids.documentoId, [
    // A palavra existe, mas o vetor aponta para outro assunto: só a busca por palavra o acha.
    { pagina: 7, conteudo: TEXTO_AMOSTRA, vetor: vetor({ [PRAZO]: 1 }) },
    // Sem a palavra, mas com o mesmo sentido da pergunta: só a busca vetorial o acha.
    { pagina: 9, conteudo: TEXTO_PROTOTIPO, vetor: vetor({ [AMOSTRA]: 1 }) },
    {
      pagina: 2,
      conteudo: "O prazo de entrega é de dez dias corridos contados da ordem de fornecimento.",
      vetor: vetor({ [OUTRO]: 1 }),
    },
    {
      pagina: 3,
      conteudo: "As propostas serão abertas em sessão pública na data indicada no preâmbulo.",
      vetor: vetor({ [OUTRO]: 1, 3: 1 }),
    },
  ]);
  return ids;
}

const ia = iaComVetores({ [PERGUNTA]: vetor({ [AMOSTRA]: 1 }) });

describe("buscarTrechos", () => {
  beforeEach(async () => {
    await banco.db.edital.deleteMany();
    await banco.db.usoIa.deleteMany();
  });

  it("traz entre os primeiros o trecho que tem a palavra da pergunta", async () => {
    const { editalId } = await semearEdital();
    const trechos = await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA, 3);

    const doAmostra = trechos.find((t) => t.conteudo === TEXTO_AMOSTRA);
    expect(doAmostra).toBeDefined();
    expect(doAmostra?.pagina).toBe(7);
    expect(doAmostra?.palavra).toMatchObject({ posicao: 1 });
    expect(doAmostra?.palavra?.nota).toBeGreaterThan(0);
    expect(trechos.map((t) => t.conteudo).slice(0, 2)).toContain(TEXTO_AMOSTRA);
  });

  it("acha pelo sentido o trecho que não tem a palavra", async () => {
    const { editalId } = await semearEdital();
    const trechos = await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA, 3);

    const prototipo = trechos.find((t) => t.conteudo === TEXTO_PROTOTIPO);
    expect(prototipo).toBeDefined();
    expect(prototipo?.palavra).toBeNull();
    expect(prototipo?.vetorial).toMatchObject({ posicao: 1 });
    expect(prototipo?.vetorial?.nota).toBeCloseTo(1, 5);
    expect(trechos.map((t) => t.conteudo).slice(0, 2)).toContain(TEXTO_PROTOTIPO);
  });

  it("devolve cada trecho com página, conteúdo, as duas notas e a nota RRF, no formato do contrato", async () => {
    const { editalId, documentoId } = await semearEdital();
    const trechos = await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA, 4);

    expect(trechos).toHaveLength(4);
    for (const t of trechos) {
      expect(TrechoEncontradoSchema.parse(t)).toEqual(t);
      expect(t.documentoId).toBe(documentoId);
    }
    // Ordenados pela nota RRF, do maior para o menor.
    expect(trechos.map((t) => t.rrf)).toEqual([...trechos.map((t) => t.rrf)].sort((a, b) => b - a));
  });

  it("nunca traz trecho de outro edital, mesmo com trechos idênticos", async () => {
    const primeiro = await semearEdital();
    const segundo = await semearEdital();

    const trechos = await buscarTrechos({ db: banco.db, ia }, primeiro.editalId, PERGUNTA, 20);
    expect(trechos.length).toBeGreaterThan(0);
    expect(trechos.every((t) => t.documentoId === primeiro.documentoId)).toBe(true);

    const doSegundo = await buscarTrechos({ db: banco.db, ia }, segundo.editalId, PERGUNTA, 20);
    expect(doSegundo.every((t) => t.documentoId === segundo.documentoId)).toBe(true);
    expect(new Set([...trechos, ...doSegundo].map((t) => t.chunkId)).size).toBe(trechos.length + doSegundo.length);
  });

  it("junta os documentos do edital e ignora os de outro", async () => {
    const { editalId, documentoId } = await semearEdital();
    const extra = await banco.db.documento.create({
      data: { editalId, urlOrigem: "https://arquivos.test/anexo.pdf", nome: "anexo.pdf", status: "indexado" },
    });
    await semear(extra.id, [
      { pagina: 1, conteudo: "Anexo: a amostra será devolvida ao licitante.", vetor: vetor({ [AMOSTRA]: 1 }) },
    ]);

    const trechos = await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA, 20);
    expect(new Set(trechos.map((t) => t.documentoId))).toEqual(new Set([documentoId, extra.id]));
  });

  it("pergunta que vira tsquery vazia não quebra: só a busca vetorial responde", async () => {
    const { editalId } = await semearEdital();
    // "de a o" são só stopwords em português: a tsquery fica vazia.
    const trechos = await buscarTrechos(
      { db: banco.db, ia: iaComVetores({ "de a o": vetor({ [AMOSTRA]: 1 }) }) },
      editalId,
      "de a o",
      3,
    );
    expect(trechos.length).toBeGreaterThan(0);
    expect(trechos.every((t) => t.palavra === null && t.vetorial !== null)).toBe(true);
  });

  it("pergunta em linguagem natural acha pela palavra o trecho que tem só um dos termos (OU)", async () => {
    const { editalId, documentoId } = await criarEditalComDocumento();
    const pergunta = "o edital exige amostra do produto?";
    await semear(documentoId, [
      { pagina: 4, conteudo: "Será avaliada a amostra na sessão pública.", vetor: vetor({ [PRAZO]: 1 }) },
      { pagina: 5, conteudo: "As propostas serão abertas em sessão pública.", vetor: vetor({ [OUTRO]: 1 }) },
    ]);
    const trechos = await buscarTrechos({ db: banco.db, ia: iaComVetores({}) }, editalId, pergunta, 3);
    const achado = trechos.find((t) => t.pagina === 4);
    expect(achado?.palavra).toMatchObject({ posicao: 1 });
  });

  it("na busca por palavra, o trecho com mais termos da pergunta fica à frente do que tem um só", async () => {
    const { editalId, documentoId } = await criarEditalComDocumento();
    await semear(documentoId, [
      { pagina: 1, conteudo: "A amostra será devolvida.", vetor: vetor({ [OUTRO]: 1 }) },
      { pagina: 2, conteudo: "O edital exige amostra do produto cotado.", vetor: vetor({ [OUTRO]: 1 }) },
      { pagina: 3, conteudo: "O edital prevê sessão pública.", vetor: vetor({ [OUTRO]: 1 }) },
      { pagina: 6, conteudo: "Texto sem relação alguma.", vetor: vetor({ [OUTRO]: 1 }) },
    ]);
    const linhas = await buscaPorPalavra(banco.db, editalId, "o edital exige amostra do produto?", 10);
    expect(linhas[0]?.pagina).toBe(2);
    expect(linhas.map((l) => l.pagina).sort()).toEqual([1, 2, 3]);
    expect(linhas[0]!.nota).toBeGreaterThan(linhas[1]!.nota);
  });

  it("pergunta com aspas e barra invertida não quebra a busca por palavra", async () => {
    const { editalId } = await semearEdital();
    await expect(buscaPorPalavra(banco.db, editalId, `d'água \\ "x" | & !`, 5)).resolves.toBeInstanceOf(Array);
  });

  it("pergunta só com pontuação não quebra", async () => {
    const { editalId } = await semearEdital();
    await expect(buscarTrechos({ db: banco.db, ia }, editalId, "?!...", 3)).resolves.toBeInstanceOf(Array);
  });

  it("pergunta em branco ou k zero devolvem lista vazia sem chamar a IA", async () => {
    const { editalId } = await semearEdital();
    const chamadas: string[][] = [];
    const espia: DepsBusca["ia"] = {
      gerarEmbeddings: (textos) => {
        chamadas.push(textos);
        return ia.gerarEmbeddings(textos);
      },
    };
    expect(await buscarTrechos({ db: banco.db, ia: espia }, editalId, "   ", 5)).toEqual([]);
    expect(await buscarTrechos({ db: banco.db, ia: espia }, editalId, PERGUNTA, 0)).toEqual([]);
    expect(chamadas).toEqual([]);
  });

  it("edital sem trechos devolve lista vazia", async () => {
    const { editalId } = await criarEditalComDocumento();
    expect(await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA)).toEqual([]);
  });

  it("devolve no máximo k trechos", async () => {
    const { editalId } = await semearEdital();
    expect(await buscarTrechos({ db: banco.db, ia }, editalId, PERGUNTA, 2)).toHaveLength(2);
  });

  it("gera o embedding pelo serviço de IA: grava o uso e respeita o teto diário", async () => {
    const { editalId } = await semearEdital();
    const { modelos } = criarModelosFalsos({ provedor: "openai", nome: "text-embedding-3-small", tokensEmbedding: 5 });
    const servico = criarServicoIa({ db: banco.db, modelos, tetoDiarioMicrodolares: 1_000_000 });

    await buscarTrechos({ db: banco.db, ia: servico }, editalId, PERGUNTA, 3);
    const usos = await banco.db.usoIa.findMany();
    expect(usos).toHaveLength(1);
    expect(usos[0]).toMatchObject({ operacao: "embedding", tokensEntrada: 5 });
    expect(usos[0]!.custoMicrodolares).toBeGreaterThan(0n);

    const sem = criarServicoIa({ db: banco.db, modelos, tetoDiarioMicrodolares: 0 });
    await expect(buscarTrechos({ db: banco.db, ia: sem }, editalId, PERGUNTA, 3)).rejects.toBeInstanceOf(
      TetoDiarioAtingidoError,
    );
  });
});

describe("busca vetorial filtrada com muitos editais (iterative scan do HNSW)", () => {
  const QTD_OUTROS = 600;
  const QTD_DO_EDITAL = 30;
  let editalId: string;
  let documentoId: string;
  let dbIndice: PrismaClient;

  /** Gerador pseudoaleatório determinístico (mulberry32): o grafo do HNSW sai igual a cada execução. */
  function aleatorio(semente: number): () => number {
    let a = semente;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Eixo AMOSTRA mais ruído denso: `ruido` grande afasta o vetor da pergunta (que é o eixo AMOSTRA puro). */
  function comRuido(sorteio: () => number, ruido: number): number[] {
    return Array.from({ length: DIMENSAO_EMBEDDING }, (_, i) => (i === AMOSTRA ? 1 : 0) + (sorteio() - 0.5) * ruido);
  }

  beforeAll(async () => {
    await banco.db.edital.deleteMany();
    const sorteio = aleatorio(42);
    // Edital pedido: trechos mais longe da pergunta (ruído grande).
    ({ editalId, documentoId } = await criarEditalComDocumento());
    await semear(
      documentoId,
      Array.from({ length: QTD_DO_EDITAL }, (_, i) => ({
        conteudo: `Trecho ${i} do edital pedido.`,
        vetor: comRuido(sorteio, 0.25 + sorteio() * 0.25),
      })),
    );
    // Outros editais: centenas de trechos MAIS próximos da pergunta que os do edital pedido.
    for (let e = 0; e < 3; e++) {
      const outro = await criarEditalComDocumento();
      await semear(
        outro.documentoId,
        Array.from({ length: QTD_OUTROS / 3 }, (_, i) => ({
          conteudo: `Trecho ${i} de outro edital.`,
          vetor: comRuido(sorteio, 0.02 + sorteio() * 0.2),
        })),
      );
    }
    await banco.db.$executeRaw`ANALYZE chunks`;
    // Cliente próprio que proíbe o scan sequencial e o Sort: com tão pouco dado o planejador preferiria ler a
    // tabela (ou o índice por documento) e ordenar, e o que este teste quer provar é o comportamento do HNSW.
    const url = new URL(banco.databaseUrl);
    url.searchParams.set("options", "-c enable_seqscan=off -c enable_sort=off");
    dbIndice = criarClienteDb(url.toString());
  }, 120_000);
  afterAll(() => dbIndice?.$disconnect());

  const alvo = () => `[${vetor({ [AMOSTRA]: 1 }).join(",")}]`;
  const consultaVetorial = (iterativo: boolean) =>
    dbIndice.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL hnsw.iterative_scan = ${iterativo ? "relaxed_order" : "off"}`);
      return tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM chunks WHERE documento_id = ANY(${[documentoId]}::uuid[])
        ORDER BY embedding <=> ${alvo()}::vector LIMIT 20`;
    });

  it("o planejador usa o índice HNSW nesta consulta", async () => {
    const plano = await dbIndice.$queryRaw<{ "QUERY PLAN": string }[]>`
      EXPLAIN SELECT id FROM chunks WHERE documento_id = ANY(${[documentoId]}::uuid[])
      ORDER BY embedding <=> ${alvo()}::vector LIMIT 20`;
    expect(plano.map((l) => l["QUERY PLAN"]).join("\n")).toContain("chunks_embedding_hnsw_idx");
  });

  it("sem iterative scan o índice entrega menos trechos do que o pedido (a razão de ligá-lo)", async () => {
    expect((await consultaVetorial(false)).length).toBeLessThan(20);
  });

  it("com iterative scan o índice continua andando até achar os 20 trechos do edital", async () => {
    expect(await consultaVetorial(true)).toHaveLength(20);
  });

  it("buscarTrechos devolve os k trechos do edital pedido, e só dele", async () => {
    const trechos = await buscarTrechos({ db: dbIndice, ia }, editalId, PERGUNTA, 8);
    expect(trechos).toHaveLength(8);
    expect(trechos.every((t) => t.documentoId === documentoId)).toBe(true);
    expect(trechos.every((t) => t.vetorial !== null)).toBe(true);
  });
});
