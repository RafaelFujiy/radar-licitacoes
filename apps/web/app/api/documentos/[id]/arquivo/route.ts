import { repassarParaApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

/** Proxy do PDF: o link `[p. N]` aponta para cá, com `#page=N`, e o PDF passa em streaming, inline. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return repassarParaApi(req, id, (i) => `/documentos/${i}/arquivo`, { method: "GET" });
}
