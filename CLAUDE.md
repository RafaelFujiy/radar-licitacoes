# Radar de Licitações — contexto para o Claude

Plataforma web que busca editais no PNCP, lê os PDFs com IA (RAG) e diz a uma PME fornecedora do governo em quais licitações vale entrar. Projeto de portfólio Full Stack do Rafael, que foi analista de licitações de 2021 a 2023.

## Papéis

- **Rafael é o arquiteto e revisor.** Decide arquitetura, aprova ADRs e PRs.
- **Claude é o desenvolvedor.** Pega um card (issue), propõe um plano, escreve testes e código, abre PR para a `dev`.
- O Claude **não decide arquitetura**: biblioteca nova, tabela nova, rota ou contrato que o card não descreve, padrão novo → pergunte no card e espere.
- Toda decisão em "Decisões do arquiteto" de um card é do Rafael. Sem resposta, pare antes daquele ponto.

## Antes de qualquer código

1. Leia `docs/como-trabalhar.md` (fluxo, git, testes, PR, definição de pronto).
2. Leia o card inteiro (`gh issue view N`) e o épico dele.
3. Leia os ADRs em `docs/adr/`.
4. Mostre o plano em passos pequenos e espere o ok do Rafael.

## Stack

TypeScript 6.0 em tudo (ADR 0002); monorepo pnpm (`apps/web` Next.js App Router + Tailwind + shadcn/ui, `apps/api` Fastify, `apps/worker` BullMQ, `packages/shared` tipos e schemas Zod). PostgreSQL 16 + pgvector, Prisma (busca vetorial em `$queryRaw`), Redis + BullMQ, unpdf, Vercel AI SDK, Vitest, Testcontainers, Playwright, Docker Compose, GitHub Actions.

## Regras

- Git: branch `<tipo>/<card>-<resumo>` a partir da `dev`; commits convencionais em pt-BR com `(#N)` no fim; PR com o modelo preenchido e `Closes #N`. Nunca push na `main`, nunca `--force`, nunca `--no-verify`.
- Ambiente local: Postgres do Docker na porta **5433** (a 5432 do Mac já tem outro Postgres); Redis na 6379.
- Sem scraping de portais; só APIs oficiais (PNCP, Compras.gov.br).
- Toda chamada a LLM registra tokens e custo e respeita o teto diário. Testes usam provedor falso; só o eval chama o modelo real.
- Segredos só em `.env` (fora do git); `.env.example` com valores fictícios.
- No PR, a seção "O que este PR ensina" explica os conceitos novos com arquivo:linha: o Rafael revisa para aprender.
- Commits e PRs sem co-autoria do Claude: nada de `Co-Authored-By` nem rodapé "Generated with Claude Code".
