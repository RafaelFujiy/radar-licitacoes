import { readFileSync } from "node:fs";
import type { TrechoEncontrado } from "@radar/shared";

/** Versão do prompt em uso; vira o sufixo do arquivo e é gravada em `perguntas.prompt_versao`. */
export const PROMPT_VERSAO = "v1";

const PASTA_PROMPTS = new URL("../../prompts/", import.meta.url);

export interface PromptCarregado {
  versao: string;
  /** Texto do prompt de sistema, lido do arquivo. */
  sistema: string;
}

/**
 * Lê `prompts/<nome>.<versao>.md`. Roda no boot: se o arquivo sumir, a API nem sobe, em vez de
 * falhar na primeira pergunta. A pasta fica ao lado de `src/` e de `dist/`, então o caminho vale nos dois.
 */
export function carregarPrompt(nome: string, versao: string): PromptCarregado {
  const sistema = readFileSync(new URL(`${nome}.${versao}.md`, PASTA_PROMPTS), "utf8").trim();
  if (sistema === "") throw new Error(`O prompt ${nome}.${versao}.md está vazio.`);
  return { versao, sistema };
}

/** Mensagem do usuário: os trechos numerados com a página, na ordem de relevância, e a pergunta. */
export function montarMensagemUsuario(trechos: TrechoEncontrado[], pergunta: string): string {
  const lista = trechos.map((t, i) => `[Trecho ${i + 1} — p. ${t.pagina}]\n${t.conteudo}`).join("\n\n");
  return `<trechos>\n${lista}\n</trechos>\n\n<pergunta>\n${pergunta}\n</pergunta>`;
}
