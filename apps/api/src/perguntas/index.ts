/** O que o eval (`evals/`) reaproveita do fluxo de perguntas: o mesmo prompt, a mesma busca e as mesmas citações. */
export { ehNaoEncontrei, NAO_ENCONTREI } from "./citacoes.js";
export { gerarResposta, type DepsPerguntas, type RespostaGerada } from "./fluxo.js";
export { carregarPrompt, PROMPT_VERSAO, type PromptCarregado } from "./prompt.js";
export { K_PADRAO } from "../busca/index.js";
