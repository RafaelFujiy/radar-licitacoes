import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DocumentoInvalidoError } from "./erros.js";
import { extrairPaginas, semTexto } from "./extrair.js";
import { paragrafo, pdfComTexto, pdfCorrompido, pdfEscaneado } from "./testes/pdfs.js";

let pasta: string;
beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), "radar-teste-"));
});
afterAll(async () => {
  await rm(pasta, { recursive: true, force: true });
});

async function salvar(nome: string, bytes: Uint8Array): Promise<string> {
  const caminho = join(pasta, nome);
  await writeFile(caminho, bytes);
  return caminho;
}

describe("extrairPaginas", () => {
  it("devolve o texto de cada página, na ordem", async () => {
    const caminho = await salvar("texto.pdf", await pdfComTexto([paragrafo("luvas"), paragrafo("seringas")]));

    const { paginas } = await extrairPaginas(caminho);

    expect(paginas).toHaveLength(2);
    expect(paginas[0]).toContain("luvas");
    expect(paginas[1]).toContain("seringas");
    expect(semTexto(paginas, 100)).toBe(false);
  });

  it("devolve páginas vazias para PDF escaneado (só imagem), que conta como sem texto", async () => {
    const { paginas } = await extrairPaginas(await salvar("scan.pdf", await pdfEscaneado(3)));

    expect(paginas).toEqual(["", "", ""]);
    expect(semTexto(paginas, 100)).toBe(true);
  });

  it("classifica como PDF_CORROMPIDO o arquivo que o unpdf não abre", async () => {
    const erro = await extrairPaginas(await salvar("ruim.pdf", pdfCorrompido())).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(DocumentoInvalidoError);
    expect((erro as DocumentoInvalidoError).motivo).toBe("PDF_CORROMPIDO");
  });
});

describe("semTexto", () => {
  it("usa a média por página: uma página cheia salva um documento com folhas em branco", () => {
    const cheia = "x".repeat(300);
    expect(semTexto([cheia, "", ""], 100)).toBe(false); // média 100
    expect(semTexto([cheia, "", "", ""], 100)).toBe(true); // média 75
  });

  it("trata documento sem página como sem texto", () => {
    expect(semTexto([], 100)).toBe(true);
  });
});
