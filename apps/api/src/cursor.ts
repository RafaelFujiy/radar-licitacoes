import { z } from "zod";

/** Posição do último item da página: a ordenação é (dataPublicacao desc, id desc). */
export interface PosicaoCursor {
  dataPublicacao: Date;
  id: string;
}

const CursorSchema = z.object({ p: z.iso.datetime(), i: z.uuid() });

/** Cursor opaco para o cliente: base64url de um JSON curto. Não é segurança, só impede o cliente de depender do formato. */
export function codificarCursor({ dataPublicacao, id }: PosicaoCursor): string {
  return Buffer.from(JSON.stringify({ p: dataPublicacao.toISOString(), i: id })).toString("base64url");
}

/** Devolve a posição, ou null se o texto não for um cursor que a API emitiu. */
export function decodificarCursor(cursor: string): PosicaoCursor | null {
  try {
    const bruto: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = CursorSchema.safeParse(bruto);
    return parsed.success ? { dataPublicacao: new Date(parsed.data.p), id: parsed.data.i } : null;
  } catch {
    return null;
  }
}
