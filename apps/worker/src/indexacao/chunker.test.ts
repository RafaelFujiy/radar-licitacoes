import { getEncoding } from "js-tiktoken";
import { describe, expect, it } from "vitest";
import { cortarEmChunks, OPCOES_PADRAO } from "./chunker.js";

const enc = getEncoding("cl100k_base");
const contar = (texto: string): number => enc.encode(texto).length;

/** Texto de `n` palavras distintas ("p0 p1 ..."), para controlar o tamanho sem depender de pontuação. */
function palavras(n: number, prefixo = "p"): string {
  return Array.from({ length: n }, (_, i) => `${prefixo}${i}`).join(" ");
}

describe("cortarEmChunks", () => {
  it("página curta vira um único chunk com o texto inteiro", () => {
    const chunks = cortarEmChunks([{ numero: 1, texto: "Pregão eletrônico para compra de luvas." }]);
    expect(chunks).toEqual([
      {
        pagina: 1,
        ordem: 0,
        conteudo: "Pregão eletrônico para compra de luvas.",
        tokens: contar("Pregão eletrônico para compra de luvas."),
      },
    ]);
  });

  it("página longa vira janelas de até 500 tokens com 75 tokens de sobreposição", () => {
    const texto = palavras(1200);
    const total = contar(texto);
    const chunks = cortarEmChunks([{ numero: 1, texto }]);

    expect(chunks.length).toBe(Math.ceil((total - 75) / 425));
    for (const c of chunks) {
      expect(c.tokens).toBeLessThanOrEqual(500);
      expect(contar(c.conteudo)).toBe(c.tokens);
    }
    expect(chunks[0]?.tokens).toBe(500);
    // os últimos 75 tokens de um chunk são os primeiros 75 do seguinte
    for (let i = 1; i < chunks.length; i++) {
      const anterior = enc.encode(chunks[i - 1]!.conteudo);
      const atual = enc.encode(chunks[i]!.conteudo);
      expect(anterior.slice(-75)).toEqual(atual.slice(0, 75));
    }
    // sem a sobreposição, os chunks reconstroem a página inteira
    const reconstruido = chunks.map((c, i) => (i === 0 ? c.conteudo : enc.decode(enc.encode(c.conteudo).slice(75))));
    expect(reconstruido.join("")).toBe(texto);
  });

  it("não gera chunk para página vazia ou só com espaço", () => {
    const chunks = cortarEmChunks([
      { numero: 1, texto: "" },
      { numero: 2, texto: "  \n\t " },
      { numero: 3, texto: "conteúdo" },
    ]);
    expect(chunks.map((c) => c.pagina)).toEqual([3]);
    expect(chunks[0]?.ordem).toBe(0);
  });

  it("nenhum chunk cruza página e a ordem é global, contínua e estável", () => {
    const paginas = [
      { numero: 1, texto: palavras(700, "a") },
      { numero: 2, texto: palavras(30, "b") },
      { numero: 3, texto: palavras(900, "c") },
    ];
    const chunks = cortarEmChunks(paginas);

    expect(chunks.map((c) => c.ordem)).toEqual(chunks.map((_, i) => i));
    for (const c of chunks) {
      const pagina = paginas.find((p) => p.numero === c.pagina)!;
      expect(pagina.texto).toContain(c.conteudo);
    }
    const paginasNaOrdem = chunks.map((c) => c.pagina);
    expect(paginasNaOrdem).toEqual([...paginasNaOrdem].sort((a, b) => a - b));
    expect(cortarEmChunks(paginas)).toEqual(chunks);
    // mesmo com as páginas fora de ordem na entrada
    expect(cortarEmChunks([...paginas].reverse())).toEqual(chunks);
  });

  it("alvo e sobreposição são configuráveis", () => {
    const chunks = cortarEmChunks([{ numero: 1, texto: palavras(300) }], {
      alvoTokens: 100,
      sobreposicaoPercentual: 20,
    });
    expect(chunks[0]?.tokens).toBe(100);
    const a = enc.encode(chunks[0]!.conteudo);
    const b = enc.encode(chunks[1]!.conteudo);
    expect(a.slice(-20)).toEqual(b.slice(0, 20));
  });

  it("não deixa caractere partido ao cortar no meio de um emoji", () => {
    const texto = "😀".repeat(400); // vários tokens por emoji: a janela cairia no meio de um deles
    const chunks = cortarEmChunks([{ numero: 1, texto }], { alvoTokens: 51, sobreposicaoPercentual: 10 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.conteudo).not.toContain("�");
  });

  it("recusa configuração sem passo positivo", () => {
    expect(() => cortarEmChunks([], { alvoTokens: 0, sobreposicaoPercentual: 15 })).toThrow(RangeError);
    expect(() => cortarEmChunks([], { alvoTokens: 10, sobreposicaoPercentual: 100 })).toThrow(RangeError);
    expect(OPCOES_PADRAO).toEqual({ alvoTokens: 500, sobreposicaoPercentual: 15 });
  });
});
