import { PRECOS, PROVEDORES_GRATUITOS } from "./precos.js";

export class PrecoDesconhecidoError extends Error {
  readonly code = "PRECO_DESCONHECIDO";
  constructor(modelo: string) {
    super(`Sem preço cadastrado para o modelo "${modelo}" (veja precos.ts).`);
    this.name = "PrecoDesconhecidoError";
  }
}

export interface EntradaCusto {
  provedor: string;
  modelo: string;
  tokensEntrada: number;
  tokensSaida: number;
}

const UM_MILHAO = 1_000_000n;

/**
 * Custo em micro-dólares inteiros. Só aritmética de BigInt, sem float.
 * O total é arredondado PARA CIMA (teto): nunca registramos menos do que a chamada custou.
 * Falha se o modelo pago não tem preço, em vez de gravar custo 0 por engano.
 */
export function calcularCusto(entrada: EntradaCusto): bigint {
  if (!Number.isInteger(entrada.tokensEntrada) || !Number.isInteger(entrada.tokensSaida)) {
    throw new RangeError("tokens devem ser inteiros");
  }
  if (entrada.tokensEntrada < 0 || entrada.tokensSaida < 0) {
    throw new RangeError("tokens não podem ser negativos");
  }
  if (PROVEDORES_GRATUITOS.has(entrada.provedor)) return 0n;
  const preco = PRECOS[entrada.modelo];
  if (!preco) throw new PrecoDesconhecidoError(entrada.modelo);
  const total =
    BigInt(entrada.tokensEntrada) * preco.entradaPorMilhao + BigInt(entrada.tokensSaida) * preco.saidaPorMilhao;
  return (total + UM_MILHAO - 1n) / UM_MILHAO;
}
