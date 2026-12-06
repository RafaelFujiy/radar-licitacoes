/** Log em JSON, uma linha por evento. Injetável para os testes não poluírem a saída. */
export type Logger = (nivel: "info" | "warn" | "error", msg: string, extra?: Record<string, unknown>) => void;

export const log: Logger = (nivel, msg, extra) => {
  const linha = JSON.stringify({ level: nivel, time: new Date().toISOString(), msg, ...extra });
  if (nivel === "info") console.info(linha);
  else console.error(linha);
};
