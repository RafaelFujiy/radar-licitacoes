import { repassarParaApi } from "@/lib/proxy";

export const dynamic = "force-dynamic";

/** Proxy do stream de perguntas: o navegador fala com o Next, o Next com a api, e o SSE passa direto. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return repassarParaApi(req, id, (i) => `/editais/${i}/perguntas/stream`, { method: "POST" });
}
