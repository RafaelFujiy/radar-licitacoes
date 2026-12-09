# ADR 0004: provedor de IA, embedding único e teto diário de custo

**Status:** aceito · **Card:** #16

## Contexto

O Radar precisa de dois serviços de IA: **embedding** (para a busca vetorial dos trechos dos editais, card #17) e **chat** (para responder com base nos trechos, card #19). Cada chamada custa dinheiro, e o projeto é de portfólio, com orçamento de cerca de R$ 20 por mês. Também queremos rodar o chat localmente em desenvolvimento, sem gastar.

**Volume.** Um dia real de editais de SP tem cerca de 62,6 milhões de caracteres, ou ~16 milhões de tokens. Embedar tudo, todo dia, custaria ~R$ 53 por mês só de embedding, acima do orçamento.

## Decisão

**Modelos** (via Vercel AI SDK, pacote `packages/ai`, `@radar/ai`):

| Uso              | Provedor  | Modelo                    | Preço (conferido em 2026-12-06)                   |
| ---------------- | --------- | ------------------------- | ------------------------------------------------- |
| Chat             | Anthropic | `claude-haiku-5-5`        | US$ 0,10/M tokens de entrada, US$ 0,50/M de saída |
| Embedding        | OpenAI    | `text-embedding-3-small`  | US$ 0,02/M tokens                                 |
| Chat local (dev) | Ollama    | modelo em `OLLAMA_MODELO` | custo 0                                           |

- **Embedding de 1536 dimensões, o mesmo em todos os ambientes.** Vetores de modelos diferentes não são comparáveis: um índice gerado em desenvolvimento com outro modelo não serviria em produção. Por isso `IA_PROVEDOR=ollama` troca só o chat; `gerarEmbeddings` sempre chama a OpenAI (`IA_PROVEDOR=falso`, usado nos testes, é a única exceção, com vetores determinísticos). A coluna `vector(1536)` do card #17 usa essa dimensão, e o código recusa vetores de outro tamanho.
- **Chave exigida por operação.** A configuração carrega sem exigir chaves; `criarModeloEmbedding` exige a `OPENAI_API_KEY` e `criarModeloChat` exige a `ANTHROPIC_API_KEY` (só com `IA_PROVEDOR=anthropic`), cada um quando é criado, com erro que nomeia a variável. O worker de indexação monta só o embedding e sobe sem a chave do chat; `NOME=` vazio no `.env` conta como ausente.
- **Ollama pelo endpoint OpenAI-compatível** (`OLLAMA_URL`, padrão `http://localhost:11434/v1`), com `createOpenAI({ baseURL })` do `@ai-sdk/openai`, sem pacote novo.
- **Custo em micro-dólares inteiros** (1 US$ = 1.000.000). Os preços ficam em `packages/ai/src/precos.ts` como micro-dólares por milhão de tokens (entrada 100.000 e saída 500.000 para o Haiku; 20.000 para o embedding) junto da data da conferência. `calcularCusto` usa só `BigInt` e arredonda para cima: nunca registramos menos do que a chamada custou. Modelo pago sem preço cadastrado dá erro, não custo 0.
- **Teto diário de 120.000 micro-dólares (US$ 0,12)**, cerca de R$ 20 por mês com o dólar a ~R$ 5,60, configurável em `IA_TETO_DIARIO_MICRODOLARES`. Antes de cada chamada, `verificarTeto` soma o `custo_microdolares` do dia **UTC** em `uso_ia`; com gasto maior ou igual ao teto, lança `TETO_DIARIO_ATINGIDO` e o provedor nem é chamado. O teto confere o gasto já gravado: uma chamada que cruza o limite termina, e a seguinte é bloqueada.
- **Todo uso fica em `uso_ia`** (operação, provedor, modelo, tokens reais do `usage` do SDK e custo). Chave de API e texto de prompt nunca vão para log.
- **Indexação sob demanda.** Em vez de embedar todo edital que chega, só embedamos os editais que o usuário abre ou pergunta, mantendo o gasto de embedding proporcional ao uso e dentro do teto (detalhes no card #17).
- **Testes** usam os modelos falsos do próprio AI SDK (`MockLanguageModelV4` e `MockEmbeddingModelV4`, em `@radar/ai/testing`). Nenhum teste faz chamada de rede ou paga.

## Alternativas consideradas

- **Voyage `voyage-4-lite`** para embedding: opção barata e boa em recuperação, mas é um provider da comunidade no AI SDK e um terceiro provedor, com mais uma chave e cobrança. A OpenAI tem provider oficial e já basta.
- **Gemini** (chat ou embedding): preço competitivo, mas não traz vantagem que compense um quarto provedor.
- **Claude Sonnet 5.5** no chat: respostas melhores, porém bem mais caras por token; o Haiku 5.5 atende à tarefa de responder sobre trechos recuperados, e o teto diário é apertado. Fica como evolução se o eval de qualidade (card #19) mostrar que o Haiku não basta.
- **`ollama-ai-provider-v2`** (provider da comunidade) para o Ollama: descartado em favor do endpoint OpenAI-compatível, que dispensa dependência nova.
- **Embedding local no Ollama em desenvolvimento:** descartado: vetores de espaços diferentes não se misturam entre ambientes.

## Consequências

- Gasto máximo previsível: cerca de US$ 0,12 por dia mais a chamada que cruza o teto.
- Em desenvolvimento ainda se paga embedding (centavos), pois não há espaço vetorial local equivalente.
- Mudar o modelo de embedding exige reindexar tudo (novo ADR e migração da dimensão).
- Preços mudam: ao atualizar `precos.ts`, atualize a data de conferência e este ADR.
- O teto é de aplicação, não do provedor: convém também limitar o gasto no painel de cada provedor.
