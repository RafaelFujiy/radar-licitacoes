# Decisões de arquitetura (ADRs)

Cada decisão técnica relevante vira um arquivo curto: **Contexto**, **Decisão**, **Consequências**. Numeração sequencial, nunca reaproveitada. Uma decisão revista ganha um ADR novo que substitui o antigo.

| ADR                                                         | Decisão                                                        | Status |
| ----------------------------------------------------------- | -------------------------------------------------------------- | ------ |
| [0001](0001-monorepo-com-pnpm-workspaces.md)                | Monorepo com pnpm workspaces                                   | aceito |
| [0002](0002-typescript-6-por-causa-do-typescript-eslint.md) | TypeScript 6.0 enquanto o typescript-eslint não suporta o 7    | aceito |
| [0003](0003-fontes-oficiais-sem-scraping.md)                | Só APIs oficiais (PNCP e Compras.gov.br), sem scraping         | aceito |
| [0004](0004-provedor-de-ia-e-teto-de-custo.md)              | Provedor de IA, embedding único e teto diário de custo         | aceito |
| [0005](0005-pgvector-hnsw-e-chunks-de-500-tokens.md)        | pgvector no mesmo Postgres, índice HNSW e chunks de 500 tokens | aceito |
