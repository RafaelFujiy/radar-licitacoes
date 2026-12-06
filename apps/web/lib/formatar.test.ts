import { describe, expect, it } from "vitest";
import { formatarDataHora, formatarReais } from "./formatar";

// O Intl separa "R$" do número com espaço sem quebra (U+00A0).
const nb = (texto: string) => texto.replaceAll(" ", " ");

describe("formatarReais", () => {
  it("converte centavos em reais com separadores brasileiros", () => {
    expect(formatarReais("12500000")).toBe(nb("R$ 125.000,00"));
    expect(formatarReais("48900050")).toBe(nb("R$ 489.000,50"));
  });

  it("mantém os centavos de valores pequenos", () => {
    expect(formatarReais("5")).toBe(nb("R$ 0,05"));
    expect(formatarReais("0")).toBe(nb("R$ 0,00"));
  });

  it("mostra 'Não informado' quando o valor é sigiloso", () => {
    expect(formatarReais(null)).toBe("Não informado");
  });
});

describe("formatarDataHora", () => {
  it("mostra a data no horário de Brasília", () => {
    expect(formatarDataHora("2026-03-16T13:00:00Z")).toBe("16/03/2026, 10:00");
  });

  it("mostra 'A definir' quando não há data", () => {
    expect(formatarDataHora(null)).toBe("A definir");
  });
});
