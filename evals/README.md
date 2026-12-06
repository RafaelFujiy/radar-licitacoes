# Eval: quanto a IA acerta

Um **eval** mede a qualidade da IA com perguntas de referência. Diferente de um teste, que diz "passou ou quebrou", o eval dá uma **nota** que sobe ou desce quando o prompt, a busca ou o modelo mudam. Este eval roda o pipeline de verdade (embedding e chat reais) e falha o CI abaixo de **80%**.

> **Regra:** quem escreve as perguntas, as respostas esperadas, as páginas e os fatos-chave é o Rafael. O código nunca cria nem ajusta uma pergunta para a nota subir.

## Como funciona

1. Sobe um Postgres descartável (Testcontainers) e aplica as migrações.
2. Carrega o texto das páginas dos editais de `evals/editais/` (sem PDF).
3. Divide em chunks e indexa com o **mesmo** chunker e o mesmo embedding do worker (`indexarDocumento`).
4. Faz cada pergunta pelo **mesmo** caminho da rota `POST /editais/:id/perguntas` (`gerarResposta`: busca híbrida, prompt `responder-edital.v1.md`, citações conferidas).
5. Calcula as métricas, escreve `evals/resultados/relatorio.md` e compara com `evals/resultados/ultimo.json`.

Todo custo vai para `uso_ia` (do banco descartável), com o teto diário ligado (`IA_TETO_DIARIO_MICRODOLARES`).

## Como a nota é calculada

| Métrica                | Regra                                                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Acerto da resposta** | Todos os `fatosChave` aparecem na resposta, comparando sem acento, sem maiúsculas e com espaços normalizados.                        |
| **Acerto de página**   | A `paginaEsperada` está entre as páginas citadas (`[p. N]`) na resposta. Medido à parte; **não** entra na nota.                      |
| **Recusa correta**     | Na pergunta `semResposta`, a resposta é "não encontrei no edital" (o mesmo sinal que a rota usa: `ehNaoEncontrei`).                  |
| **Nota**               | Porcentagem de perguntas certas. Pergunta com resposta é certa se acertou a resposta; pergunta sem resposta é certa se houve recusa. |
| **Custo e latência**   | Médias por pergunta (embedding da pergunta + chat; a latência cobre busca e resposta). A indexação dos editais aparece à parte.      |

Não há LLM como juiz: a nota é determinística. Limiar: **80%** (`LIMIAR_NOTA` em `src/metricas.ts`).

## Como escrever as perguntas (`evals/dataset.json`)

O arquivo é uma lista. O PR entrega **uma entrada de exemplo marcada `SUBSTITUIR`**; apague-a e escreva as suas. Enquanto houver qualquer entrada com `SUBSTITUIR`, o eval **se recusa a rodar**.

| Campo              | O que é                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | Nome curto e único da pergunta (ex.: `prazo-entrega`). Aparece no relatório.                                                                  |
| `editalArquivo`    | Arquivo em `evals/editais/` com o texto do edital (ex.: `01a24938-....json`). Só o nome, sem pasta.                                           |
| `pergunta`         | A pergunta como um fornecedor faria (3 a 500 caracteres).                                                                                     |
| `respostaEsperada` | A resposta correta em texto corrido. Serve para quem lê o relatório; a nota usa só os `fatosChave`.                                           |
| `paginaEsperada`   | Número da página do edital em que a resposta está (a partir de 1). `null` só na pergunta sem resposta.                                        |
| `fatosChave`       | Lista de trechos que a resposta precisa conter, ex.: `["15 dias", "corridos"]`. Escolha fatos curtos e que não dependam do jeito de escrever. |
| `semResposta`      | `true` se o edital **não** responde. O certo é a IA dizer "não encontrei no edital". Nesse caso `paginaEsperada` é `null`.                    |

Regras conferidas pelo schema Zod (`src/dataset.ts`): `id` único; pergunta com resposta exige `paginaEsperada` e ao menos um fato-chave; pergunta sem resposta não tem página. O card pede 10 perguntas em 2 ou 3 editais, uma delas sem resposta no edital.

```json
{
  "id": "prazo-entrega",
  "editalArquivo": "<id-do-edital>.json",
  "pergunta": "...",
  "respostaEsperada": "...",
  "paginaEsperada": 12,
  "fatosChave": ["..."],
  "semResposta": false
}
```

## Como exportar um edital

Com o Postgres local ligado (`pnpm db:up`) e o edital já extraído pelo worker:

```bash
pnpm --filter @radar/evals exportar -- <editalId> [<editalId> ...]
```

Grava `evals/editais/<editalId>.json` com órgão, objeto, documentos e as páginas (número e texto), **sem o PDF**. Recusa qualquer banco que não seja local. Commite o arquivo: é ele que o CI usa.

## Como rodar

Precisa de Docker ligado (Testcontainers) e das chaves `ANTHROPIC_API_KEY` e `OPENAI_API_KEY` no `.env` da raiz. Chama o modelo de verdade e gasta centavos.

```bash
pnpm eval            # roda, escreve o relatório e sai com erro se a nota ficar abaixo de 80%
pnpm eval --salvar   # também atualiza evals/resultados/ultimo.json
```

Códigos de saída: `0` aprovado, `1` nota abaixo do limiar, `2` o eval nem rodou (dataset com exemplo ou inválido, edital sem exportar, chave ausente).

## Como atualizar a referência

`evals/resultados/ultimo.json` é o resultado anterior; o relatório mostra a diferença para ele (nota, custo, latência e perguntas que mudaram). Depois de uma mudança **aprovada** (prompt novo, modelo novo), rode `pnpm eval --salvar` e commite o `ultimo.json` junto com a mudança. Nunca mude pergunta, resposta ou fato-chave para a nota subir: se a pergunta estava errada, é uma decisão do Rafael, registrada no PR.

## No CI

O job `eval` (`.github/workflows/ci.yml`) roda só em PR que muda `packages/ai/**`, `apps/api/prompts/**`, `apps/api/src/perguntas/**`, `apps/api/src/busca/**` ou `evals/**`. As chaves vêm dos segredos `ANTHROPIC_API_KEY` e `OPENAI_API_KEY` do repositório; se faltar um, o job falha com uma mensagem dizendo qual. O relatório vai para o resumo do job.
