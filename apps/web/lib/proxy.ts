import { z } from "zod";
import { loadWebConfig } from "./config";

/** Cabeçalhos da api que o navegador precisa ver. O resto (encoding, tamanho, conexão) é da conexão da api, não da nossa. */
const CABECALHOS_REPASSADOS = [
  "content-type",
  "content-disposition",
  "cache-control",
  "x-vercel-ai-ui-message-stream",
  "x-accel-buffering",
];

const IdSchema = z.uuid();

/**
 * Repassa a requisição do navegador para a api e devolve a resposta SEM bufferizar: `resposta.body` é o stream da
 * api entregue como está, então cada pedaço que o modelo gera chega ao navegador na hora. Sem CORS na api: só o
 * servidor do Next fala com ela, e a chave do provedor nunca sai da api.
 *
 * - `id` precisa ser UUID: ele entra no caminho da api, então nada além disso passa.
 * - `req.signal` vai junto: se o navegador fecha a aba ou clica em "parar", a requisição à api é abortada e a api
 *   grava a resposta parcial.
 */
export async function repassarParaApi(
  req: Request,
  id: string,
  caminho: (id: string) => string,
  init: { method: "GET" | "POST" },
): Promise<Response> {
  if (!IdSchema.safeParse(id).success) return Response.json({ erro: "nao_encontrado" }, { status: 404 });
  const { API_URL } = loadWebConfig();
  try {
    const upstream = await fetch(`${API_URL}${caminho(id)}`, {
      method: init.method,
      ...(init.method === "POST" ? { headers: { "content-type": "application/json" }, body: await req.text() } : {}),
      signal: req.signal,
      cache: "no-store",
    });
    const headers = new Headers();
    for (const nome of CABECALHOS_REPASSADOS) {
      const valor = upstream.headers.get(nome);
      if (valor !== null) headers.set(nome, valor);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (err) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    console.error("proxy: a api não respondeu", err instanceof Error ? err.name : typeof err);
    return Response.json({ erro: "api_indisponivel" }, { status: 502 });
  }
}
