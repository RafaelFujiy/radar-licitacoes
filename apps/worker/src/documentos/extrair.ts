import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";
import { DocumentoInvalidoError } from "./erros.js";

export interface PdfExtraido {
  /** Texto de cada página; o índice 0 é a página 1. */
  paginas: string[];
}

/** O Postgres não aceita o caractere NUL em `text`; PDFs reais às vezes o trazem. */
function limpar(texto: string): string {
  return texto.replaceAll("\u0000", "").trim();
}

/**
 * Extrai o texto de cada página com o unpdf. Se o unpdf não consegue abrir o arquivo, é `PDF_CORROMPIDO`.
 * (O unpdf recebe os bytes inteiros: o limite de 50 MB é o que mantém isso seguro.)
 */
export async function extrairPaginas(caminho: string): Promise<PdfExtraido> {
  try {
    const bytes = new Uint8Array(await readFile(caminho));
    const pdf = await getDocumentProxy(bytes);
    try {
      const { text } = await extractText(pdf, { mergePages: false });
      return { paginas: text.map(limpar) };
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (erro) {
    throw new DocumentoInvalidoError(
      "PDF_CORROMPIDO",
      `Não foi possível abrir o PDF: ${erro instanceof Error ? erro.message : String(erro)}`,
      erro,
    );
  }
}

/** Média de caracteres por página abaixo do limiar = PDF escaneado (só imagem), que precisaria de OCR. */
export function semTexto(paginas: readonly string[], minCaracteresPorPagina: number): boolean {
  if (paginas.length === 0) return true;
  const total = paginas.reduce((soma, p) => soma + p.length, 0);
  return total / paginas.length < minCaracteresPorPagina;
}
