/** Formato textual que o pgvector aceita: `[0.1,0.2,...]`. Chega ao Postgres como parâmetro e é convertido por `::vector`. */
export function vetorParaSql(vetor: number[]): string {
  return `[${vetor.join(",")}]`;
}
