import { describe, expect, it } from "vitest";
import { montarQuery } from "./editais";

describe("montarQuery", () => {
  it("repassa só os filtros conhecidos e o cursor", () => {
    const query = montarQuery({ uf: "SP", cursor: "abc", limite: "999", qualquer: "x" });
    expect(query.toString()).toBe("uf=SP&cursor=abc");
  });

  it("ignora campo vazio, espaços e 'todos'", () => {
    expect(montarQuery({ uf: "todos", modalidade: "  ", status: "" }).toString()).toBe("");
  });

  it("usa o primeiro valor quando o parâmetro se repete", () => {
    expect(montarQuery({ uf: ["MG", "SP"] }).toString()).toBe("uf=MG");
  });
});
