# ADR 0003: só APIs oficiais, sem scraping

**Status:** aceito · **Card:** #13

## Contexto

Os editais estão espalhados em portais (Compras.gov.br, Portal de Compras Públicas, BLL, sites de prefeituras). O PNCP (Portal Nacional de Contratações Públicas) reúne as contratações da Lei 14.133 e tem API pública de consulta, sem cadastro. O Compras.gov.br também publica dados abertos. Raspar o HTML dos portais renderia mais cobertura no curto prazo, mas quebra a cada mudança de layout, pode violar termos de uso e bloqueia por IP.

## Decisão

O Radar só lê de **APIs oficiais**: PNCP (consultas e arquivos) e, quando entrar, Compras.gov.br (dados abertos). **Não há scraping de portal**, nem de páginas, nem de PDFs fora dos links que a API devolve. Chamadas reais a essas APIs ficam fora dos testes automáticos (servidor falso).

## Consequências

- Contrato estável e documentado (Swagger), com schema Zod validando toda resposta.
- Cobertura limitada ao que é publicado no PNCP; editais só em portais privados ficam de fora.
- Precisamos tratar a instabilidade da API: timeout, retry com backoff e jitter, erros tipados.
- O campo `portal_origem` vem do próprio PNCP (`usuarioNome`), não de adivinhar pela URL.
