# Como trabalhar no Radar de Licitações

Este guia diz **como** um card vira código. O **que** construir está no plano (doc "Radar de Licitações com IA — Escopo e Plano de Estudos") e nos ADRs em [`adr/`](adr/).

## Papéis

| Quem                       | Faz                                                                                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rafael (arquiteto)**     | Decide a arquitetura e as "Decisões em aberto" dos cards, escreve ou aprova os ADRs, revisa e aprova todo PR, responde às perguntas de entrevista de cada card com as próprias palavras |
| **Claude (desenvolvedor)** | Pega o card, propõe um plano, escreve testes e código, abre o PR com evidências, explica no PR o que cada parte faz                                                                     |

O Claude **não decide arquitetura**. Se o card não responde, ele pergunta no card ou no PR e espera.

## 1. O caminho de um card

```
Épico ──► card (issue #N) ──► branch ──► plano ──► testes + código ──► PR para a dev ──► revisão do Rafael ──► merge
```

1. **Escolha o card.** Na milestone da fase atual, o próximo card aberto, na ordem do épico. Se algum "Depende de" não estiver fechado, não comece.
2. **Leia o card inteiro** e o que ele manda ler. Se algo estiver vago, pergunte no card antes de codar.
3. **Crie a branch** a partir da `dev` (seção 3).
4. **Plano antes do código.** O Claude mostra o plano em passos pequenos e o Rafael confere contra o "Escopo" e o "Não pode" do card.
5. **Testes e código**, um passo por vez, commits atômicos.
6. **`pnpm check` verde** (formatação, lint, tipos e build).
7. **PR para a `dev`** com o modelo preenchido e as evidências (seção 5). O PR fecha o card com `Closes #N`.
8. **Revisão do Rafael**, ajustes, merge.
9. **Fim de fase:** PR da `dev` para a `main`, com tag `fase-N`.

## 2. Como o card é montado

- **Épico**: issue com o rótulo `épico`, um objetivo grande e os cards como sub-issues.
- **Card**: cabe em uma sessão de trabalho (uma aula do plano, cerca de 3 h de revisão do Rafael). Modelo fixo:
  - **Cabeçalho**: épico, app, tamanho, "Depende de"
  - **História de usuário** e **Contexto**
  - **Escopo** (dentro e fora)
  - **Requisitos** e **Regras**
  - **Critérios de aceite** (Dado/Quando/Então)
  - **Plano de testes**
  - **Diretrizes técnicas**: o que ler e o **Não pode**
  - **Decisões do arquiteto**: o que o Rafael precisa decidir antes ou durante o card
  - **Perguntas de entrevista** que o card prepara
- **Pronto** = critérios de aceite marcados + testes do plano verdes + `pnpm check` verde + PR aprovado. Não existe "pronto, mas falta teste".

## 3. Git

| Branch         | Para quê                                               |
| -------------- | ------------------------------------------------------ |
| `dev` (padrão) | integração do dia a dia; todo PR de card entra aqui    |
| `main`         | o que está estável; recebe a `dev` no fim de cada fase |

- Nunca push direto na `main` nem `--force` em `dev` ou `main`.
- **CI verde antes do merge.** O CI (`.github/workflows/ci.yml`) roda `pnpm check` e `pnpm test` em todo PR. Enquanto o repositório for privado, o GitHub não aplica proteção de branch: quem faz o merge confere o CI verde no PR. Quando o repositório ficar público, a proteção de `dev` e `main` passa a exigir o CI.
- Branch do card: `<tipo>/<número>-<resumo>`, ex.: `feat/12-cliente-pncp`, `fix/...`, `docs/...`, `chore/...`. Um card, uma branch, um PR.
- **Commits convencionais em pt-BR, com o card no fim**: `feat(worker): ingere editais do dia sem duplicar (#12)`, `test(api): cobre pergunta sem trecho relevante (#18)`. Cada commit compila e passa nos testes.
- Ganchos de git rodam no commit e no push. Se falharem, corrija; nunca `--no-verify`.

### Comandos de conferência

| Comando       | O que faz                                                                                 | Quando roda sozinho                   |
| ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------- |
| `pnpm format` | Prettier corrige a formatação do repo                                                     | pre-commit, só nos arquivos do commit |
| `pnpm lint`   | ESLint com regras de tipo e de arquitetura (`any`, `process.env` fora de `config.ts`)     | dentro do `pnpm check`                |
| `pnpm check`  | formatação conferida + lint + typecheck + build                                           | pre-push (lefthook)                   |
| `pnpm test`   | Vitest: unitários e integração (Docker ligado para o Testcontainers)                      | à mão antes do PR, e no CI em todo PR |
| `pnpm e2e`    | Playwright: o fluxo no navegador (Docker com Postgres e Redis ligado, `pnpm build` feito) | job `e2e` do CI em todo PR            |

Os ganchos são instalados pelo `pnpm install` (script `prepare`). Regra do lint desligada só com comentário na linha explicando o porquê.

## 4. Testes

Teste serve para **regra e fluxo**. Nome do teste em português descrevendo o comportamento: `não duplica edital quando a ingestão roda duas vezes`. Bug corrigido ganha primeiro o teste que o reproduz.

| Tipo       | Para quê                                                       | Ferramenta                 |
| ---------- | -------------------------------------------------------------- | -------------------------- |
| Unitário   | funções puras: chunker, normalização, cálculo de custo         | Vitest                     |
| Integração | rota ou job com Postgres e Redis reais                         | Vitest + Testcontainers    |
| E2E        | fluxo no navegador: abrir edital e perguntar                   | Playwright                 |
| Eval       | qualidade da IA: perguntas de referência com resposta esperada | script próprio, roda no CI |

- Cada teste cria os próprios dados e roda em qualquer ordem.
- Integração usa banco descartável. Nunca rode nada contra um banco que não seja local.
- Chamada a LLM em teste de unidade ou integração usa provedor falso. Só o eval chama o modelo de verdade.

### Pirâmide de testes

Muitos testes baratos embaixo, poucos caros em cima. Cada camada cobre uma coisa e não repete a de baixo.

| Camada     | O que cobre no projeto                                                                                          | Roda com                              | Quando roda                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| Unitário   | Função pura: chunker, RRF, limpeza de citações, cálculo de custo, formatação                                    | `pnpm test` (Vitest, sem I/O)         | todo PR                                                              |
| Integração | Rota ou job com Postgres e Redis reais (busca híbrida, rotas da API, ingestão), IA falsa                        | `pnpm test` (Vitest + Testcontainers) | todo PR                                                              |
| E2E        | O fluxo do usuário no navegador: lista → edital → pergunta → resposta com a página citada. API e web de verdade | `pnpm e2e` (Playwright, só Chromium)  | job `e2e` do CI em todo PR                                           |
| Eval       | Qualidade da IA: perguntas de referência com resposta esperada, contra o modelo real (card #23)                 | `pnpm eval` (script próprio)          | job `eval` do CI, só em PR que mexe em IA, prompt, busca ou `evals/` |

Como o E2E é montado (`tests/e2e`):

- Banco próprio `radar_e2e` no mesmo Postgres do `docker-compose` (criado no `globalSetup`) e Redis no banco lógico 15. Nunca o banco `radar` de dev.
- API de boot próprio (`src/api-e2e.ts`): o mesmo `buildApp` com os modelos falsos de `@radar/ai/testing`. Sem rede e sem chave.
- Portas 3101 (API) e 3100 (web compilada), para rodar junto com o `pnpm dev`. Rode `pnpm build` antes de `pnpm e2e`.
- Cada teste cria o próprio edital pelo Prisma (`src/dados.ts`); o worker não sobe, então o edital "não indexado" fica não indexado.
- O E2E confere o link da citação (`/api/documentos/<id>/arquivo#page=N`), mas não abre o PDF: não depende de rede.

Como o eval é montado (`evals/`, detalhes no `evals/README.md`):

- O Rafael escreve as perguntas, as respostas, as páginas e os fatos-chave em `evals/dataset.json`; o Claude nunca escreve nem ajusta uma pergunta para a nota subir.
- Usa o mesmo caminho do produto: o chunker e o `indexarDocumento` do worker, e o `gerarResposta` da rota (busca híbrida, prompt versionado, citações conferidas), num Postgres descartável do Testcontainers. O texto das páginas dos editais de referência fica em `evals/editais/` (sem o PDF).
- A nota é a porcentagem de perguntas certas: todos os fatos-chave na resposta (sem acento, sem maiúsculas) ou, na pergunta sem resposta no edital, a recusa "não encontrei no edital". Abaixo de 80% o comando sai com erro e o CI falha. Sem LLM como juiz.
- Chama o modelo de verdade (cobra centavos, registrado em `uso_ia`, com o teto diário ligado): por isso só roda à mão e no job `eval`, nunca no `pnpm test`. As chaves vêm dos segredos `ANTHROPIC_API_KEY` e `OPENAI_API_KEY` do GitHub.
- `pnpm eval --salvar` guarda o resultado em `evals/resultados/ultimo.json`; o relatório da próxima rodada mostra a diferença para ele.

## 5. O PR

Preencha o modelo (`.github/pull_request_template.md`):

1. `Closes #N`
2. **Critérios de aceite** copiados do card e marcados
3. **Testes**: saída do `pnpm check` e do `pnpm test`
4. **Antes e depois**: print, saída de terminal ou resposta da API (arraste a imagem para o PR; não commite prints)
5. **O que este PR ensina**: os conceitos novos e onde estão no código, para o Rafael revisar entendendo
6. **Checklist** de segurança e custo

## 6. Migrações

| Comando                                  | Quando usar                                                                                   |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm --filter @radar/db migrate:deploy` | Só **aplicar** as migrações que já existem: clone limpo, CI, produção. Nunca cria nada        |
| `pnpm db:migrate` (`prisma migrate dev`) | **Só com `--create-only`**: gera o SQL da migração nova para você revisar. Nunca para aplicar |

**Por que os índices ficam em SQL cru.** O `chunks_embedding_hnsw_idx` (HNSW, busca semântica) e o `chunks_tsv_idx` (GIN, busca textual) são criados à mão em `20261206210000_chunks_pgvector/migration.sql`, porque o schema do Prisma não suporta índice HNSW nem índice sobre coluna `Unsupported`. O Prisma não os enxerga e, a cada `migrate dev`, quer gerar um `DROP INDEX` para os dois. Se esse `DROP` for aplicado, a busca do chat perde o índice sem aviso.

**Como criar uma migração nova sem apagar os índices:**

1. Edite o `schema.prisma`.
2. Gere o SQL sem aplicar: `pnpm --filter @radar/db exec prisma migrate dev --create-only --name <nome>`.
3. Abra o `migration.sql` gerado e apague os `DROP INDEX "chunks_embedding_hnsw_idx";` e `DROP INDEX "chunks_tsv_idx";`.
4. Aplique: `pnpm --filter @radar/db migrate:deploy`. Rodar `pnpm db:migrate` sem `--create-only` cai na mesma armadilha: depois de aplicar, ele compara de novo e volta a pedir uma migração com os `DROP INDEX`.

**Proteção.** `packages/db/src/drift.int.test.ts` aplica as migrações num Postgres descartável e roda `prisma migrate diff` contra o schema. Qualquer diferença além desses dois índices (coluna sem migração, índice desconhecido) faz o `pnpm test` falhar. A lista dos índices conhecidos está em `packages/db/src/drift.ts`; índice novo em SQL cru entra nela, com o motivo.

## 7. Regras de arquitetura

1. **A API responde rápido; o que é lento vai para a fila** e roda no worker.
2. **Tudo que cruza fronteira tem schema Zod** (entrada da API, resposta do LLM, payload de job), definido em `packages/shared`.
3. **Idempotência**: rodar de novo não duplica (`pncp_id` único, hash do PDF).
4. **Configuração só em `config`**, validada com Zod no boot. Nada de `process.env` espalhado.
5. **Custo de IA sempre registrado**: toda chamada grava tokens e custo; o teto diário bloqueia quando estoura.
6. **Sem scraping.** Só APIs oficiais (PNCP e Compras.gov.br).
7. **Datas em UTC, dinheiro em centavos inteiros.**

## 8. Trabalhando com o Claude

1. **Contexto primeiro**: "Leia o `CLAUDE.md`, o card #N e o que ele manda ler. Faça um plano em passos pequenos antes de escrever código."
2. **Confira o plano** contra o card. Recuse plano que invente pasta, biblioteca ou padrão fora do card ou dos ADRs.
3. **Teste primeiro** sempre que der.
4. **Desconfie**: "funciona" só com teste passando ou print da execução.

Sinais de que saiu do trilho: biblioteca nova sem ADR; `any`; `process.env` fora de `config`; regra de negócio no controller ou no front; teste apagado para passar; segredo no código.

## 9. Nunca

- Segredo (chave de API, senha real) em código, commit, print, PR ou issue. Só em `.env`, com modelo fictício em `.env.example`.
- Pular ganchos, CI ou revisão.
- Chamar a API paga de LLM em loop sem o teto de gasto ligado.

## 10. Definição de pronto

- [ ] Critérios de aceite do card atendidos
- [ ] Testes do plano escritos e verdes
- [ ] `pnpm check` verde
- [ ] Sem segredo, dado pessoal ou `console.log` esquecido
- [ ] Documentação atualizada no mesmo PR (README, ADR, glossário do plano)
- [ ] PR com evidências, `Closes #N` e aprovação do Rafael
- [ ] Rafael respondeu as perguntas de entrevista do card
