import type { TrechoEncontrado } from "@radar/shared";
import { describe, expect, it } from "vitest";
import { ehNaoEncontrei, limparCitacoes } from "./citacoes.js";

let n = 0;
function trecho(pagina: number, conteudo = `texto da página ${pagina}`): TrechoEncontrado {
  n += 1;
  const id = `00000000-0000-7000-8000-${String(n).padStart(12, "0")}`;
  return { chunkId: id, documentoId: id, pagina, conteudo, vetorial: null, palavra: null, rrf: 0.03 };
}

const trechos = [trecho(3), trecho(4), trecho(12)];
const paginas = (r: ReturnType<typeof limparCitacoes>) => r.citacoes.map((c) => c.pagina);

describe("limparCitacoes", () => {
  it("mantém a citação de uma página que estava nos trechos e devolve o trecho dela", () => {
    const r = limparCitacoes("O prazo é de 10 dias [p. 3].", trechos);
    expect(r.texto).toBe("O prazo é de 10 dias [p. 3].");
    expect(r.citacoes).toEqual([
      { documentoId: trechos[0]!.documentoId, pagina: 3, chunkId: trechos[0]!.chunkId, trecho: "texto da página 3" },
    ]);
  });

  it("remove a citação de página inventada do texto e da lista", () => {
    const r = limparCitacoes("Exige amostra [p. 99]. O prazo é 10 dias [p. 4].", trechos);
    expect(r.texto).toBe("Exige amostra. O prazo é 10 dias [p. 4].");
    expect(paginas(r)).toEqual([4]);
  });

  it("entende [p.3] sem espaço e [P. 3] em maiúscula", () => {
    expect(paginas(limparCitacoes("a [p.3] b [P. 4]", trechos))).toEqual([3, 4]);
  });

  it("entende intervalo [pp. 3-4] e lista [pp. 3, 12]", () => {
    expect(paginas(limparCitacoes("a [pp. 3-4]", trechos))).toEqual([3, 4]);
    expect(paginas(limparCitacoes("a [pp. 3, 12]", trechos))).toEqual([3, 12]);
  });

  it("em colchete com páginas válidas e inventadas, fica só com as válidas", () => {
    const r = limparCitacoes("a [pp. 3-5]", trechos);
    expect(r.texto).toBe("a [pp. 3, 4]");
    expect(paginas(r)).toEqual([3, 4]);
  });

  it("não expande um intervalo absurdo", () => {
    const r = limparCitacoes("a [pp. 1-100000]", trechos);
    expect(r.citacoes).toEqual([]);
    expect(r.texto).toBe("a");
  });

  it("lista a página uma vez só quando ela é citada de novo", () => {
    const r = limparCitacoes("a [p. 3]. b [p. 3]. c [p. 12].", trechos);
    expect(paginas(r)).toEqual([3, 12]);
    expect(r.texto).toBe("a [p. 3]. b [p. 3]. c [p. 12].");
  });

  it("usa o trecho mais bem colocado da página quando há vários", () => {
    const melhor = trecho(7, "o melhor");
    const r = limparCitacoes("a [p. 7]", [melhor, trecho(7, "o pior")]);
    expect(r.citacoes[0]).toMatchObject({ chunkId: melhor.chunkId, trecho: "o melhor" });
  });

  it('"não encontrei no edital" fica sem citações, com ou sem ponto, maiúscula ou citação solta', () => {
    for (const texto of ["não encontrei no edital", "Não encontrei no edital.", "não encontrei no edital [p. 3]"]) {
      expect(limparCitacoes(texto, trechos)).toEqual({ texto: "não encontrei no edital", citacoes: [] });
    }
  });

  it("resposta parcial que menciona não ter encontrado não é a resposta vazia", () => {
    const r = limparCitacoes("O prazo é 10 dias [p. 3]. Não encontrei no edital o valor da multa.", trechos);
    expect(paginas(r)).toEqual([3]);
    expect(r.texto).toContain("Não encontrei no edital o valor da multa.");
  });

  it("texto sem citação segue sem citações", () => {
    expect(limparCitacoes("Resposta sem página.", trechos)).toEqual({ texto: "Resposta sem página.", citacoes: [] });
  });
});

describe("ehNaoEncontrei", () => {
  it("só vale para a frase exata", () => {
    expect(ehNaoEncontrei("Não encontrei no edital!")).toBe(true);
    expect(ehNaoEncontrei("Não encontrei no edital o prazo.")).toBe(false);
  });
});
