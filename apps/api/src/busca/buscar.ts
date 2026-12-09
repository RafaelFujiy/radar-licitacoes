import type { ServicoIa } from "@radar/ai";
import { vetorParaSql, type PrismaClient } from "@radar/db";
import type { TrechoEncontrado } from "@radar/shared";
import { fundirRrf, K_RRF } from "./rrf.js";

export const K_PADRAO = 8;
export const CANDIDATOS_PADRAO = 20;
/** O padrão do pgvector (`hnsw.ef_search`); sobe quando pedimos mais candidatos que isto. */
const EF_SEARCH_PADRAO = 40;

export interface DepsBusca {
  db: PrismaClient;
  /** Só o que a busca usa do serviço de IA: gera o embedding da pergunta, confere o teto e grava `uso_ia`. */
  ia: Pick<ServicoIa, "gerarEmbeddings">;
  /** Quantos candidatos cada busca (vetorial e palavra) entrega para a fusão. Padrão 20. */
  candidatos?: number;
  /** Constante do RRF. Padrão 60. */
  kRrf?: number;
}

/** Linha crua devolvida pelas duas consultas; `nota` é a similaridade (vetorial) ou o `ts_rank` (palavra). */
export interface LinhaBusca {
  id: string;
  documento_id: string;
  pagina: number;
  conteudo: string;
  nota: number;
}

/**
 * Busca vetorial: os `limite` trechos do edital mais próximos da pergunta (distância de cosseno `<=>`).
 *
 * Com filtro, o HNSW sozinho pararia depois de `ef_search` candidatos e poderia entregar menos
 * trechos do edital que o pedido (os vizinhos mais próximos são de outros editais). O `iterative_scan`
 * do pgvector 0.8 faz o índice continuar andando pelo grafo até juntar `limite` linhas ou chegar em
 * `max_scan_tuples`. Os `SET LOCAL` só valem dentro da transação, então não vazam para a conexão do pool.
 */
export async function buscaVetorial(
  db: PrismaClient,
  editalId: string,
  vetor: number[],
  limite: number,
): Promise<LinhaBusca[]> {
  const embedding = vetorParaSql(vetor);
  const efSearch = Math.max(EF_SEARCH_PADRAO, limite);
  return db.$transaction(async (tx) => {
    // Os documentos do edital saem antes, e o filtro vai como `documento_id = ANY(...)` direto em `chunks`:
    // o filtro fica no próprio nó do índice (o plano é um Index Scan com Filter), sem depender de como o
    // planejador ordenaria um JOIN com `documentos`.
    const documentos = await tx.documento.findMany({ where: { editalId }, select: { id: true } });
    if (documentos.length === 0) return [];
    await tx.$executeRaw`SET LOCAL hnsw.iterative_scan = relaxed_order`;
    // `SET` não aceita parâmetro; `set_config(..., true)` é o equivalente local à transação e aceita.
    await tx.$queryRaw`SELECT set_config('hnsw.ef_search', ${String(efSearch)}, true)`;
    return tx.$queryRaw<LinhaBusca[]>`
      SELECT id, documento_id, pagina, conteudo, 1 - (embedding <=> ${embedding}::vector) AS nota
      FROM chunks
      WHERE documento_id = ANY(${documentos.map((d) => d.id)}::uuid[]) AND embedding IS NOT NULL
      ORDER BY embedding <=> ${embedding}::vector
      LIMIT ${limite}`;
  });
}

/**
 * Busca por palavra: os termos da pergunta ligados por OU (`|`) contra a coluna `tsv` (índice GIN),
 * ordenada por `ts_rank`, que põe na frente o trecho que casa mais termos.
 *
 * Por que não `websearch_to_tsquery` direto: ele liga os termos com E, então "exige amostra?" só casaria
 * trecho com "exige" **e** "amostra"; pergunta em linguagem natural quase nunca casa assim.
 *
 * Como a consulta é montada (tudo em SQL; o texto do usuário só entra como parâmetro):
 * 1. `to_tsvector('portuguese', pergunta)` aplica o dicionário português (stopwords saem, "exige" e
 *    "exigida" viram o mesmo lexema) e devolve os lexemas sem repetição;
 * 2. `unnest` os separa e `string_agg` os junta com ` | `, cada um entre aspas simples, sem `'` nem `\`
 *    (que o parser de tsquery leria como escape), para nunca virar operador;
 * 3. `to_tsquery('simple', ...)`: o dicionário `simple` não refaz o stemming de lexemas que já são stems.
 *
 * Pergunta só com stopwords ou pontuação não gera lexema: o texto fica vazio, a tsquery é vazia e o `@@`
 * não casa com nada (zero linhas, sem erro).
 */
export async function buscaPorPalavra(
  db: PrismaClient,
  editalId: string,
  pergunta: string,
  limite: number,
): Promise<LinhaBusca[]> {
  return db.$queryRaw<LinhaBusca[]>`
    WITH termos AS (
      SELECT coalesce(
        string_agg('''' || translate(lexeme, '''' || chr(92), '') || '''', ' | ')
          FILTER (WHERE translate(lexeme, '''' || chr(92), '') <> ''),
        ''
      ) AS texto
      FROM unnest(to_tsvector('portuguese', ${pergunta}))
    ), q AS (
      SELECT to_tsquery('simple', texto) AS consulta FROM termos
    )
    SELECT c.id, c.documento_id, c.pagina, c.conteudo, ts_rank(c.tsv, q.consulta) AS nota
    FROM chunks c
    JOIN documentos d ON d.id = c.documento_id, q
    WHERE d.edital_id = ${editalId}::uuid AND c.tsv @@ q.consulta
    ORDER BY nota DESC, c.id
    LIMIT ${limite}`;
}

/**
 * Busca híbrida nos trechos de UM edital: significado (vetor) + palavra exata (full-text), fundidos por RRF.
 * Trecho de outro edital nunca entra: as duas consultas filtram por `documentos.edital_id`.
 *
 * O embedding da pergunta passa pelo serviço de IA (confere o teto diário e grava `uso_ia`); pergunta
 * em branco ou `k <= 0` devolve `[]` sem gastar nada.
 */
export async function buscarTrechos(
  deps: DepsBusca,
  editalId: string,
  pergunta: string,
  k: number = K_PADRAO,
): Promise<TrechoEncontrado[]> {
  const texto = pergunta.trim();
  if (texto === "" || k <= 0) return [];
  const candidatos = Math.max(deps.candidatos ?? CANDIDATOS_PADRAO, k);

  const {
    vetores: [vetor],
  } = await deps.ia.gerarEmbeddings([texto]);
  if (!vetor) throw new Error("O serviço de IA não devolveu o embedding da pergunta.");

  const [porSentido, porPalavra] = await Promise.all([
    buscaVetorial(deps.db, editalId, vetor, candidatos),
    buscaPorPalavra(deps.db, editalId, texto, candidatos),
  ]);

  const linhas = new Map<string, LinhaBusca>();
  for (const linha of [...porSentido, ...porPalavra]) linhas.set(linha.id, linha);
  const notaDe = (lista: LinhaBusca[], id: string): number | undefined => lista.find((l) => l.id === id)?.nota;

  return fundirRrf([porSentido.map((l) => l.id), porPalavra.map((l) => l.id)], deps.kRrf ?? K_RRF)
    .slice(0, k)
    .map((item): TrechoEncontrado => {
      const linha = linhas.get(item.id);
      if (!linha) throw new Error(`Trecho ${item.id} sumiu entre a busca e a fusão.`);
      const [posVetorial, posPalavra] = item.posicoes;
      const notaVetorial = notaDe(porSentido, item.id);
      const notaPalavra = notaDe(porPalavra, item.id);
      return {
        chunkId: linha.id,
        documentoId: linha.documento_id,
        pagina: linha.pagina,
        conteudo: linha.conteudo,
        vetorial: posVetorial && notaVetorial !== undefined ? { nota: notaVetorial, posicao: posVetorial } : null,
        palavra: posPalavra && notaPalavra !== undefined ? { nota: notaPalavra, posicao: posPalavra } : null,
        rrf: item.nota,
      };
    });
}
