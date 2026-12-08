/** O que o eval (`evals/`) reaproveita da indexação: o mesmo chunker e o mesmo `indexarDocumento` do worker. */
export { OPCOES_PADRAO, type OpcoesChunker } from "./chunker.js";
export { indexarDocumento, type DepsIndexar } from "./indexar.js";
export type { Logger } from "../log.js";
