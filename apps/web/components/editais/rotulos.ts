import type { StatusProcessamento } from "@radar/shared";

export const ROTULO_STATUS: Record<StatusProcessamento, string> = {
  pendente: "Pendente",
  baixado: "PDF baixado",
  extraido: "Texto extraído",
  indexado: "Indexado",
  erro: "Erro no processamento",
};

export const VARIANTE_STATUS: Record<StatusProcessamento, "default" | "secondary" | "destructive"> = {
  pendente: "secondary",
  baixado: "secondary",
  extraido: "secondary",
  indexado: "default",
  erro: "destructive",
};
