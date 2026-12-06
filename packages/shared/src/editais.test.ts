import { describe, expect, it } from "vitest";
import { LIMITE_MAXIMO, LIMITE_PADRAO, ListarEditaisQuerySchema } from "./editais.js";

describe("ListarEditaisQuerySchema", () => {
  it("usa o limite padrão e aceita a query vazia", () => {
    expect(ListarEditaisQuerySchema.parse({})).toEqual({ limite: LIMITE_PADRAO });
  });

  it("normaliza a UF para maiúsculas e converte o limite de texto para número", () => {
    expect(ListarEditaisQuerySchema.parse({ uf: "sp", limite: "5" })).toEqual({ uf: "SP", limite: 5 });
  });

  it.each([
    ["limite acima do máximo", { limite: String(LIMITE_MAXIMO + 1) }],
    ["limite zero", { limite: "0" }],
    ["UF com 3 letras", { uf: "SPX" }],
    ["data inválida", { publicadoDe: "ontem" }],
    ["status desconhecido", { status: "qualquer" }],
  ])("rejeita %s", (_nome, query) => {
    expect(ListarEditaisQuerySchema.safeParse(query).success).toBe(false);
  });
});
