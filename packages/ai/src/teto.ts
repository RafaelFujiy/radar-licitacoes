import type { PrismaClient } from "@radar/db";

export class TetoDiarioAtingidoError extends Error {
  readonly code = "TETO_DIARIO_ATINGIDO";
  constructor(
    readonly gastoMicrodolares: bigint,
    readonly tetoMicrodolares: bigint,
  ) {
    super(`Teto diário de IA atingido: gasto ${gastoMicrodolares} de ${tetoMicrodolares} micro-dólares.`);
    this.name = "TetoDiarioAtingidoError";
  }
}

/** O que o teto precisa do banco: só a soma do uso. Facilita testar sem Postgres. */
export type BancoDeUso = Pick<PrismaClient, "usoIa">;

/** [início, fim) do dia UTC que contém `agora`. */
export function limitesDoDiaUtc(agora: Date): { inicio: Date; fim: Date } {
  const inicio = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()));
  const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
  return { inicio, fim };
}

/** Soma o custo registrado no dia UTC de `agora`. */
export async function gastoDoDia(db: BancoDeUso, agora: Date): Promise<bigint> {
  const { inicio, fim } = limitesDoDiaUtc(agora);
  const soma = await db.usoIa.aggregate({
    _sum: { custoMicrodolares: true },
    where: { criadoEm: { gte: inicio, lt: fim } },
  });
  return soma._sum.custoMicrodolares ?? 0n;
}

/** Lança `TetoDiarioAtingidoError` se o gasto do dia já alcançou o teto. Chame ANTES do provedor. */
export async function verificarTeto(db: BancoDeUso, agora: Date, tetoMicrodolares: number | bigint): Promise<void> {
  const teto = BigInt(tetoMicrodolares);
  const gasto = await gastoDoDia(db, agora);
  if (gasto >= teto) throw new TetoDiarioAtingidoError(gasto, teto);
}
