/** Constante do Reciprocal Rank Fusion (decisão do arquiteto no card #18). Quanto maior, mais as posições se nivelam. */
export const K_RRF = 60;

export interface ItemFundido {
  id: string;
  /** Soma de `1 / (k + posição)` nas listas em que o item aparece. */
  nota: number;
  /** Posição (1 = primeiro) do item em cada lista, na ordem das listas; `null` onde ele não aparece. */
  posicoes: (number | null)[];
}

/**
 * Reciprocal Rank Fusion: junta rankings sem comparar notas de escalas diferentes (cosseno vs. `ts_rank`),
 * usando só a posição. Cada lista contribui com `1 / (k + posição)`, a posição começando em 1.
 *
 * - Item que aparece só numa lista ainda pontua; listas vazias são aceitas (tudo vazio devolve `[]`).
 * - Id repetido na mesma lista conta só na primeira ocorrência.
 * - Ordem do resultado, estável e determinística: nota maior primeiro; empate → melhor posição em
 *   qualquer lista (menor número); empate → id em ordem alfabética.
 */
export function fundirRrf(listas: readonly (readonly string[])[], k: number = K_RRF): ItemFundido[] {
  const itens = new Map<string, ItemFundido>();
  listas.forEach((lista, indiceLista) => {
    lista.forEach((id, i) => {
      let item = itens.get(id);
      if (!item) {
        item = { id, nota: 0, posicoes: listas.map(() => null) };
        itens.set(id, item);
      }
      if (item.posicoes[indiceLista] !== null) return;
      const posicao = i + 1;
      item.posicoes[indiceLista] = posicao;
      item.nota += 1 / (k + posicao);
    });
  });

  const melhorPosicao = (item: ItemFundido): number =>
    Math.min(...item.posicoes.filter((p): p is number => p !== null));
  return [...itens.values()].sort(
    (a, b) => b.nota - a.nota || melhorPosicao(a) - melhorPosicao(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
