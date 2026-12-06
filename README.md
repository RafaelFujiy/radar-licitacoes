# Radar de Licitações

[![CI](https://github.com/RafaelFujiy/radar-licitacoes/actions/workflows/ci.yml/badge.svg?branch=dev)](https://github.com/RafaelFujiy/radar-licitacoes/actions/workflows/ci.yml)

Encontra editais públicos no PNCP, lê os PDFs com IA e mostra a pequenas empresas em quais licitações vale a pena entrar. Cobre editais do ComprasNet e do Portal de Compras Públicas, entre outros.

> Em construção. Fase 1 (MVP) prevista para fevereiro de 2027.

## O problema

Um analista de licitações perde horas lendo editais de 80 páginas para descobrir se a empresa vende o que o órgão compra. Trabalhei nessa função de 2021 a 2023.

## O que faz

- Ingestão diária de editais via API pública do PNCP
- Chat com o edital, com resposta citando a página
- Extração dos itens e comparação com o catálogo da empresa
- Alertas de oportunidade por e-mail

## Stack

Next.js · Fastify · PostgreSQL + pgvector · Prisma · Redis + BullMQ · Vercel AI SDK · Vitest · Testcontainers · Playwright · Docker · GitHub Actions

## Decisões técnicas

Ver [`docs/adr`](docs/adr).

## Como trabalhamos

Ver [`docs/como-trabalhar.md`](docs/como-trabalhar.md).

## Como rodar

```bash
cp .env.example .env
pnpm install
pnpm db:up      # Postgres (porta 5433) e Redis no Docker
pnpm db:migrate # cria as tabelas (Prisma, packages/db)
pnpm db:seed    # 3 editais fictícios; pode rodar de novo sem duplicar
pnpm dev        # web :3000, api :3001, worker
```

Saúde da api: `GET /healthz` (processo vivo) e `GET /readyz` (Postgres e Redis respondendo).
