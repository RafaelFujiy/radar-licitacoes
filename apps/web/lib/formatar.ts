const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dataHora = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const soData = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

/** Centavos (string inteira, como a API envia) em reais: "1250000" → "R$ 12.500,00". Nulo = sigiloso. */
export function formatarReais(centavos: string | null): string {
  if (centavos === null) return "Não informado";
  return reais.format(Number(centavos) / 100);
}

/** Instante ISO (UTC) no horário de Brasília. */
export function formatarDataHora(iso: string | null): string {
  return iso === null ? "A definir" : dataHora.format(new Date(iso));
}

export function formatarData(iso: string): string {
  return soData.format(new Date(iso));
}
