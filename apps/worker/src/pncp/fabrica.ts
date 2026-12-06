import type { WorkerConfig } from "../config.js";
import { PncpCliente } from "./cliente.js";

/** Monta o cliente do PNCP a partir da config do worker. */
export function criarPncpCliente(config: WorkerConfig): PncpCliente {
  return new PncpCliente({
    consultaUrl: config.PNCP_CONSULTA_URL,
    apiUrl: config.PNCP_API_URL,
    uf: config.PNCP_UF,
    modalidade: config.PNCP_MODALIDADE,
    tentativas: config.PNCP_TENTATIVAS,
    timeoutMs: config.PNCP_TIMEOUT_MS,
  });
}
