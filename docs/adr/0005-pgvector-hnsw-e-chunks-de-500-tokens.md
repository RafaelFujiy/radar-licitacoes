# ADR 0005: pgvector no mesmo Postgres, índice HNSW e chunks de 500 tokens

**Status:** aceito · **Card:** #17

## Contexto

Para responder perguntas sobre um edital (card #19), o Radar precisa achar os trechos do PDF mais parecidos com a pergunta. Isso exige guardar um vetor (embedding) por trecho e buscar os vizinhos mais próximos. Também queremos achar palavras exatas (número do item, CNPJ, "ata de registro de preços"), onde a busca vetorial é fraca.

## Decisão

**pgvector no mesmo Postgres**, tabela `chunks` ao lado de `editais`, `documentos` e `paginas`, em vez de um banco vetorial separado (Pinecone, Qdrant, Weaviate).

- O chunk pertence a um documento por chave estrangeira com `ON DELETE CASCADE`: apagar o edital apaga os vetores, e uma transação troca documento, chunks e status de uma vez. Num banco separado isso seriam dois sistemas para manter consistentes.
- O volume cabe: o recorte atual (SP, pregão, indexação sob demanda, ADR 0004) gera dezenas de milhares de chunks, não centenas de milhões.
- Uma peça a menos para subir, pagar e proteger. O `docker-compose.yml` e o Testcontainers já usam a imagem `pgvector/pgvector:pg16`.
- Filtros (por edital, UF, data) são SQL comum no mesmo `WHERE` da busca vetorial.

**Dimensão 1536**, a do `text-embedding-3-small` (ADR 0004): `embedding vector(1536)`. O código recusa vetores de outro tamanho. Trocar o modelo exige nova migração e reindexar tudo.

**Índice HNSW** com `vector_cosine_ops` (`USING hnsw (embedding vector_cosine_ops)`). O HNSW é um grafo em camadas: a busca desce de nó em nó até a vizinhança da consulta, sem comparar com todos os vetores. **Ele troca precisão por velocidade**: o resultado é aproximado (pode perder um vizinho verdadeiro; o recall é ajustável com `hnsw.ef_search`, e os parâmetros `m` e `ef_construction` ficam nos padrões), e o índice ocupa memória e custa mais para construir. Sem índice, a busca exata compara com todas as linhas, o que não escala. Escolhemos HNSW e não IVFFlat porque o HNSW não precisa de treino sobre dados já existentes: funciona com a tabela vazia e cresce com a indexação sob demanda. A distância é o cosseno (`<=>`), a usual para embeddings de texto.

**Busca textual junto:** a coluna `tsv tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', conteudo)) STORED` com índice GIN. Como é gerada pelo Postgres, nunca fica fora de sincronia com o texto. O card #18 combina as duas buscas.

**Chunk de 500 tokens com 15% de sobreposição (75 tokens), sem cruzar página:**

- 500 tokens (~2.000 caracteres) é grande o bastante para uma cláusula inteira e pequeno o bastante para o vetor representar um assunto só; trechos maiores diluem o significado, menores perdem contexto.
- A sobreposição evita que uma frase cortada na fronteira some da busca: o fim de um chunk é o começo do próximo.
- Não cruzar página mantém a citação exata ("página 12") que o produto promete. O custo é um chunk menor no fim de cada página.
- Contagem com `js-tiktoken` (`cl100k_base`), o tokenizer do modelo de embedding: a coluna `tokens` é exata, e a janela nunca passa de 500. O alvo e a sobreposição são configuráveis em `config.ts`.

**Escrita e leitura por SQL cru.** O Prisma não conhece `vector` nem `tsvector` (`Unsupported`): inserimos com `$executeRaw` (`::vector`) e buscamos com `$queryRaw`. A migração é escrita à mão (`CREATE EXTENSION`, índices HNSW e GIN, coluna gerada); por isso o `prisma migrate dev` enxerga os dois índices como diferença e propõe removê-los: **nunca aceite esse trecho** ao gerar uma migração nova.

## Alternativas consideradas

- **Banco vetorial separado:** mais recursos de escala que não precisamos, ao custo de outra conta, outra fila de falhas e consistência entre dois bancos.
- **IVFFlat:** índice menor e mais rápido de construir, mas precisa de dados para treinar as listas e perde recall se a distribuição muda; mal combina com indexação incremental.
- **Chunk por parágrafo ou por cláusula:** respeita melhor o sentido, mas os PDFs de edital têm quebras de linha irregulares; a janela de tokens é previsível e fácil de testar. Pode evoluir depois, medindo no eval do card #19.

## Consequências

- Reindexar um documento não duplica: os chunks são apagados e reinseridos numa transação, e `(documento_id, ordem)` é único.
- Documentos com o mesmo hash copiam os chunks por `INSERT…SELECT`, sem nova chamada paga.
- A busca vetorial é aproximada: o eval do card #19 mede se o recall basta.
- Mudar tamanho de chunk ou modelo exige reindexar (o custo cai em `uso_ia`, sob o teto diário).
