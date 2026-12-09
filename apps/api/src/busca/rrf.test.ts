import { describe, expect, it } from "vitest";
import { K_RRF, fundirRrf } from "./rrf.js";

describe("fundirRrf", () => {
  it("usa k=60 por padrão", () => {
    expect(K_RRF).toBe(60);
  });

  it("soma 1/(k + posição) com a posição começando em 1", () => {
    const r = fundirRrf([["a", "b"], ["b"]]);
    // b: 2º na lista 1 e 1º na lista 2; a: só 1º na lista 1.
    expect(r.map((i) => i.id)).toEqual(["b", "a"]);
    expect(r[0]?.nota).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(r[1]?.nota).toBeCloseTo(1 / 61, 12);
  });

  it("aceita outro k", () => {
    expect(fundirRrf([["a"]], 10)[0]?.nota).toBeCloseTo(1 / 11, 12);
  });

  it("pontua o item que aparece só numa lista e guarda a posição em cada uma", () => {
    const r = fundirRrf([["a", "b"], ["c"]]);
    expect(r.find((i) => i.id === "a")?.posicoes).toEqual([1, null]);
    expect(r.find((i) => i.id === "c")?.posicoes).toEqual([null, 1]);
    expect(r.every((i) => i.nota > 0)).toBe(true);
  });

  it("sobe o item que as duas listas acham, mesmo longe do topo", () => {
    const r = fundirRrf([
      ["a", "b", "c", "x"],
      ["y", "z", "x"],
    ]);
    expect(r.map((i) => i.id).slice(0, 2)).toEqual(["x", "a"]);
  });

  it("funciona com uma lista vazia", () => {
    expect(fundirRrf([["a", "b"], []]).map((i) => i.id)).toEqual(["a", "b"]);
    expect(fundirRrf([[], ["a", "b"]]).map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("devolve vazio quando todas as listas são vazias ou não há listas", () => {
    expect(fundirRrf([[], []])).toEqual([]);
    expect(fundirRrf([])).toEqual([]);
  });

  it("desempata pela melhor posição e depois pelo id", () => {
    // a e b têm a mesma nota (1º numa lista, 2º na outra); c e d empatam em nota e em melhor posição.
    const simetrico = fundirRrf([
      ["b", "a"],
      ["a", "b"],
    ]);
    expect(simetrico.map((i) => i.id)).toEqual(["a", "b"]);

    // "z" é 1º só na lista 1, "a" é 1º só na lista 2: mesma nota e mesma melhor posição → id.
    expect(fundirRrf([["z"], ["a"]]).map((i) => i.id)).toEqual(["a", "z"]);
  });

  it("é determinístico: a mesma entrada dá sempre a mesma ordem", () => {
    const listas = [
      ["m", "n", "o"],
      ["o", "p", "m"],
    ];
    expect(fundirRrf(listas)).toEqual(fundirRrf(listas));
  });

  it("conta só a primeira ocorrência de um id repetido na mesma lista", () => {
    const [a] = fundirRrf([["a", "a"]]);
    expect(a?.nota).toBeCloseTo(1 / 61, 12);
    expect(a?.posicoes).toEqual([1]);
  });
});
