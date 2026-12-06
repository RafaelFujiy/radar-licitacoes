# ADR 0001: monorepo com pnpm workspaces

- **Status:** aceito
- **Data:** 2026-12-05
- **Decisor:** Rafael

## Contexto

O sistema tem três apps em TypeScript (web, api, worker) que compartilham tipos e schemas Zod. Separar em três repositórios obrigaria a publicar um pacote a cada mudança de tipo.

## Decisão

Um só repositório com pnpm workspaces: `apps/*` para o que roda e `packages/*` para o que é importado. Sem Turborepo ou Nx por enquanto.

## Consequências

- Uma mudança de schema em `packages/shared` vale na hora nos três apps.
- Um PR pode mudar API e front juntos.
- Sem cache de build: se o build passar de alguns minutos, reavaliar o Turborepo num novo ADR.
