import { PDFDocument, StandardFonts } from "pdf-lib";

/** PNG 1x1 válido: serve de "imagem escaneada" sem commitar nenhum binário. */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** PDF com uma página por texto; cada texto é quebrado em linhas curtas (o pdf-lib não quebra sozinho). */
export async function pdfComTexto(paginas: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  for (const texto of paginas) {
    const pagina = doc.addPage([595, 842]);
    const linhas = texto.match(/.{1,70}(\s|$)/g) ?? [texto];
    linhas.forEach((linha, i) => pagina.drawText(linha.trim(), { x: 40, y: 800 - i * 14, size: 10, font: fonte }));
  }
  return await doc.save();
}

/** PDF "escaneado": cada página só tem uma imagem, sem nenhum texto. */
export async function pdfEscaneado(totalPaginas: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const imagem = await doc.embedPng(PNG_1X1);
  for (let i = 0; i < totalPaginas; i++) {
    doc.addPage([595, 842]).drawImage(imagem, { x: 0, y: 0, width: 595, height: 842 });
  }
  return await doc.save();
}

/** Começa como PDF, mas o resto é lixo: o unpdf não consegue abrir. */
export function pdfCorrompido(): Uint8Array {
  return Buffer.from("%PDF-1.7\nisto não é um PDF de verdade, falta tudo\n");
}

/** ZIP/DOCX: começa com `PK`. */
export function zip(): Uint8Array {
  return Buffer.concat([Buffer.from("PK\u0003\u0004"), Buffer.alloc(64)]);
}

/** Texto longo o bastante para passar do limiar de 100 caracteres por página. */
export function paragrafo(assunto: string): string {
  return `Edital de pregão eletrônico para ${assunto}. O objeto desta licitação é o registro de preços para aquisição de materiais, conforme condições e quantidades estabelecidas no termo de referência anexo.`;
}
