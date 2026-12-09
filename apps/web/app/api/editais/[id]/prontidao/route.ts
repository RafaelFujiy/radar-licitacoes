import { repassarParaApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

/** Proxy da consulta de prontidão (sem IA): a tela chama de tempos em tempos enquanto o edital é preparado. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return repassarParaApi(req, id, (i) => `/editais/${i}/prontidao`, { method: "GET" });
}
