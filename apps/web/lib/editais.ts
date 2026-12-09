import {
  EditalDetalheSchema,
  ListarEditaisResponseSchema,
  type EditalDetalhe,
  type ListarEditaisResponse,
} from "@radar/shared";
import { loadWebConfig } from "./config";

/** Parâmetros da URL que a página repassa à api. Tudo o que não está aqui é descartado. */
export const FILTROS = ["uf", "portalOrigem", "modalidade", "status", "publicadoDe", "publicadoAte"] as const;
export type Filtro = (typeof FILTROS)[number];

/** Valor do `<select>` que significa "sem filtro". */
export const TODOS = "todos";

export type ParametrosUrl = Record<string, string | string[] | undefined>;

/** Monta a querystring da api a partir da URL da página; campo vazio ou "todos" não filtra. */
export function montarQuery(params: ParametrosUrl): URLSearchParams {
  const query = new URLSearchParams();
  for (const chave of [...FILTROS, "cursor"] as const) {
    const bruto = params[chave];
    const valor = (Array.isArray(bruto) ? bruto[0] : bruto)?.trim();
    if (valor && valor !== TODOS) query.set(chave, valor);
  }
  return query;
}

/** Chama a api direto (server component). Filtro, ordem e paginação vêm prontos de lá. */
export async function buscarEditais(query: URLSearchParams): Promise<ListarEditaisResponse> {
  const { API_URL } = loadWebConfig();
  const res = await fetch(`${API_URL}/editais?${query.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`A api respondeu ${res.status} ao listar editais`);
  return ListarEditaisResponseSchema.parse(await res.json());
}

/** O edital com os documentos e o indicador de indexado. `null` quando a api responde 404 (id que não existe). */
export async function buscarEdital(id: string): Promise<EditalDetalhe | null> {
  const { API_URL } = loadWebConfig();
  const res = await fetch(`${API_URL}/editais/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`A api respondeu ${res.status} ao buscar o edital`);
  return EditalDetalheSchema.parse(await res.json());
}
