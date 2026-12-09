# Radar de Licitações

[![CI](https://github.com/RafaelFujiy/radar-licitacoes/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/RafaelFujiy/radar-licitacoes/actions/workflows/ci.yml)

Encontra os editais públicos no PNCP, lê os PDFs com IA e responde perguntas sobre o edital citando a página. O próximo passo é indicar a pequenas empresas em quais licitações vale a pena entrar, comparando os itens do edital com o catálogo da empresa.

![Chat com o edital](docs/demo.gif)

## O problema

Um analista de licitações perde horas lendo editais de 80 páginas para descobrir se a empresa vende o que o órgão compra. Trabalhei nessa função de 2021 a 2023.

## O que faz

**Já funciona**

- Ingestão diária de editais pela API pública do PNCP
- Leitura dos PDFs e busca híbrida (pgvector + texto)
- Chat com o edital, com resposta citando a página
- Custo de IA registrado em cada chamada, com teto diário
- Eval de qualidade da IA, rodando no CI

**Próximas fases**

- Extração dos itens e comparação com o catálogo da empresa
- Alertas de oportunidade por e-mail
- Demo público

## Arquitetura

```mermaid
flowchart LR
  subgraph Cliente
    nav[Navegador]
  end
  subgraph Servicos[Serviços]
    web[web<br/>Next.js]
    api[api<br/>Fastify]
    worker[worker<br/>BullMQ]
  end
  subgraph Dados[Dados]
    pg[(PostgreSQL<br/>+ pgvector)]
    redis[(Redis<br/>filas BullMQ)]
  end
  pncp[API do PNCP<br/>editais e PDFs]
  emb[OpenAI<br/>text-embedding-3-small]
  chat[Anthropic<br/>claude-haiku-5-5]

  nav --> web --> api
  api --> pg
  api <--> redis
  worker <--> redis
  worker -->|consulta| pncp
  pncp -->|editais e PDFs| worker
  worker -->|extração e chunks| emb
  emb -->|vetores| pg
  api -->|busca híbrida| pg
  api -->|trechos + pergunta| chat
  chat -->|resposta em streaming| api
  api -->|tokens e custo, com teto diário| uso[(uso_ia)]
  worker -->|custo dos embeddings| uso
```

O **worker** busca os editais e baixa os PDFs do PNCP, extrai o texto de cada página, divide em chunks, gera os embeddings e grava tudo no Postgres. A **api** recebe a pergunta, faz a busca híbrida (vetorial e texto) nos chunks do edital e entrega os trechos ao modelo de chat, que responde em streaming citando a página. Toda chamada de IA grava tokens e custo em `uso_ia`, e a api recusa a chamada quando o teto diário é atingido ([ADR 0004](docs/adr/0004-provedor-de-ia-e-teto-de-custo.md)). (A tabela `uso_ia` fica no mesmo Postgres; o desenho a separa só para destacar o registro de custo.)

## Stack

Next.js · Fastify · PostgreSQL + pgvector · Prisma · Redis + BullMQ · Vercel AI SDK · Vitest · Testcontainers · Playwright · Docker · GitHub Actions

## Qualidade da IA

Um eval mede quanto a IA acerta. Rodada de 2026-12-06, com `claude-haiku-5-5` no chat e `text-embedding-3-small` no embedding:

| Métrica                            | Resultado            |
| ---------------------------------- | -------------------- |
| Nota (perguntas respondidas certo) | 90% (9 de 10)        |
| Página citada certa                | 88,9%                |
| Recusa correta (sem resposta)      | 100%                 |
| Custo médio por resposta           | US$ 0,000741         |
| Latência média                     | 2263 ms              |
| Custo de indexar os 2 editais      | US$ 0,002337 (total) |

Como funciona: são 10 perguntas escritas por mim sobre 2 editais reais (Unesp e Taubaté), uma delas sem resposta no edital. Cada resposta é julgada por fatos-chave que precisam aparecer no texto, sem LLM como juiz. O CI falha se a nota ficar abaixo de 80%. O eval roda o mesmo caminho da rota de perguntas, com os modelos reais.

Os dados estão em [`evals/dataset.json`](evals/dataset.json) (perguntas e respostas esperadas) e [`evals/resultados/ultimo.json`](evals/resultados/ultimo.json) (resultado da rodada). Como o eval funciona por dentro: [`evals/README.md`](evals/README.md).

**Falha conhecida:** a pergunta "Qual a data limite para envio das propostas?" erra. A resposta está na capa do edital (p. 1) e a busca não recupera a capa, então o modelo responde "não encontrei no edital".

## Limitações

- Municípios com até 20 mil habitantes têm até 01/04/2027 para integrar ao PNCP; os editais deles podem não estar lá.
- As descrições e unidades dos itens no PNCP não seguem padrão, o que dificulta comparar itens entre editais.
- Por padrão, a ingestão traz só pregão eletrônico de SP (`PNCP_UF=SP` e `PNCP_MODALIDADE=6`, em `apps/worker/src/config.ts`); para outro recorte, defina essas variáveis no `.env`.
- O eval ainda é pequeno: 10 perguntas, 2 editais.
- PDFs escaneados (só imagem, sem texto) não são lidos: não há OCR, e o documento fica marcado com erro `PDF_SEM_TEXTO` e fora da busca.

## Decisões técnicas

Ver [`docs/adr`](docs/adr).

## Como trabalhamos

Ver [`docs/como-trabalhar.md`](docs/como-trabalhar.md).

## Como rodar

### Requisitos

- Node.js 24 ou mais novo
- pnpm 12.26.0 (o `packageManager` do `package.json` fixa; com o Corepack ligado, ele baixa sozinho)
- Docker, para o Postgres (com pgvector) e o Redis
- Uma chave da OpenAI (`OPENAI_API_KEY`, para os embeddings) e uma da Anthropic (`ANTHROPIC_API_KEY`, para o chat)

### Passo a passo

```bash
git clone https://github.com/RafaelFujiy/radar-licitacoes.git
cd radar-licitacoes
cp .env.example .env
```

Abra o `.env` e troque as duas chaves fictícias (`ANTHROPIC_API_KEY` e `OPENAI_API_KEY`) pelas suas. O `.env` nunca vai para o git.

```bash
pnpm install
pnpm build       # o web lê os pacotes compilados (packages/*)
pnpm db:up       # Postgres (porta 5433) e Redis (porta 6379) no Docker
pnpm --filter @radar/db migrate:deploy  # cria as tabelas (aplica as migrações do repo)
```

Ingira os editais de um dia. Use um dia útil recente (`AAAA-MM-DD`): a API do PNCP é consultada por data de publicação, e o recorte atual é pregão eletrônico em SP.

```bash
pnpm ingest --data 2026-12-03
```

Isso grava todos os editais do dia (centenas) e enfileira o download dos PDFs. Quem baixa e extrai o texto é o worker, que sobe junto com o restante:

```bash
pnpm dev         # web :3000, api :3001 e worker (deixe rodando)
```

Espere alguns minutos até os PDFs serem processados (cerca de 10 min para um dia cheio; o worker mostra o andamento no terminal). Você não precisa esperar todos: basta o edital que for perguntar estar com os documentos prontos. Depois escolha um edital:

1. Abra <http://localhost:3000/editais> e entre em um edital.
2. Para indexar sem esperar a tela, pegue o id do edital na URL (`/editais/<id>`) e rode, em outro terminal, `pnpm indexar --edital <id>`. Se você abrir o edital e perguntar sem indexar, a própria api pede a indexação ao worker e a tela avisa que está preparando.
3. Faça uma pergunta, por exemplo "Qual o prazo de entrega dos materiais?". A resposta chega em streaming, com a página citada.

> **Custa dinheiro, pouco.** A indexação de um edital e cada pergunta chamam a IA e custam centavos de dólar (na rodada do eval, US$ 0,000741 por resposta). O teto diário é `IA_TETO_DIARIO_MICRODOLARES` no `.env` (padrão 120000, ou US$ 0,12); ao atingi-lo, a api recusa novas chamadas até o dia UTC seguinte.

Opcional: `pnpm db:seed` cria 3 editais fictícios, sem PDF, só para ver a lista. Eles não servem para perguntar.

Saúde da api: `GET /healthz` (processo vivo) e `GET /readyz` (Postgres e Redis respondendo).

### Testes

```bash
pnpm test                 # unitários e integração (precisa do Docker ligado)
pnpm build && pnpm e2e    # Playwright: abre o edital e pergunta no navegador
pnpm eval                 # eval de qualidade da IA; usa as chaves reais e gasta centavos
```
