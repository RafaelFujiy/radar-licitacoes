# ADR 0002: TypeScript 6.0 enquanto o typescript-eslint não suporta o 7

- **Status:** aceito
- **Data:** 2026-12-05
- **Decisor:** Rafael

## Contexto

O card #8 adotou o TypeScript 7.0, o compilador reescrito em Go. No card #10 escolhemos ESLint + Prettier para lint e formatação. O typescript-eslint 8.74, que faz o ESLint entender TypeScript, aceita `typescript` de 4.8.4 até antes da 6.1, e usa a API em JavaScript do compilador (`createProgram`) até para analisar o código. O pacote `typescript` 7.0.2 não expõe essa API.

## Decisão

Usar o TypeScript 6.0.3 no repositório todo, com um único compilador.

Alternativas descartadas:

- **Biome no lugar do ESLint:** mantém o TS 7, mas tem menos regras que usam tipos e muda a escolha de ferramenta do card #10.
- **Dois compiladores** (TS 7 no `tsc`, TS 6 no ESLint): os dois podem discordar sobre o mesmo código.

## Consequências

- `typecheck` mais lento que no TS 7; irrelevante no tamanho atual.
- Reavaliar quando o typescript-eslint suportar o TypeScript 7: trocar a versão num PR próprio, com um ADR que substitui este.
