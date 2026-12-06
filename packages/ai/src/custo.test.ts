import { describe, expect, it } from "vitest";
import { PrecoDesconhecidoError, calcularCusto } from "./custo.js";

const haiku = (tokensEntrada: number, tokensSaida: number) =>
  calcularCusto({ provedor: "anthropic", modelo: "claude-haiku-5-5", tokensEntrada, tokensSaida });

describe("calcularCusto", () => {
  it("cobra US$ 0,10 por milhão de entrada e US$ 0,50 por milhão de saída do Haiku", () => {
    expect(haiku(1_000_000, 0)).toBe(100_000n);
    expect(haiku(0, 1_000_000)).toBe(500_000n);
    expect(haiku(1_000_000, 1_000_000)).toBe(600_000n);
  });

  it("cobra US$ 0,02 por milhão no embedding", () => {
    const custo = calcularCusto({
      provedor: "openai",
      modelo: "text-embedding-3-small",
      tokensEntrada: 1_000_000,
      tokensSaida: 0,
    });
    expect(custo).toBe(20_000n);
  });

  it("arredonda para cima: 1 token já custa 1 micro-dólar", () => {
    expect(haiku(1, 0)).toBe(1n);
    expect(haiku(0, 1)).toBe(1n);
    expect(haiku(10, 0)).toBe(1n); // 10 * 0,1 = 1 exato
    expect(haiku(11, 0)).toBe(2n); // 1,1 sobe para 2
  });

  it("não perde precisão em valores grandes (acima de 2^53)", () => {
    // 10^13 + 1 tokens x 500.000 passa de 5 * 10^18, além dos 2^53 que um float representa com exatidão.
    expect(haiku(0, 10_000_000_000_001)).toBe(5_000_000_000_001n);
  });

  it("zero tokens custa zero", () => {
    expect(haiku(0, 0)).toBe(0n);
  });

  it("Ollama e o provedor falso custam 0, qualquer modelo", () => {
    expect(
      calcularCusto({ provedor: "ollama", modelo: "llama3.2", tokensEntrada: 5_000_000, tokensSaida: 5_000_000 }),
    ).toBe(0n);
    expect(calcularCusto({ provedor: "falso", modelo: "x", tokensEntrada: 9, tokensSaida: 9 })).toBe(0n);
  });

  it("recusa modelo pago sem preço cadastrado em vez de gravar custo 0", () => {
    expect(() =>
      calcularCusto({ provedor: "anthropic", modelo: "claude-inexistente", tokensEntrada: 1, tokensSaida: 1 }),
    ).toThrow(PrecoDesconhecidoError);
  });

  it("recusa tokens negativos ou fracionados", () => {
    expect(() => haiku(-1, 0)).toThrow(RangeError);
    expect(() => haiku(1.5, 0)).toThrow(RangeError);
  });
});
