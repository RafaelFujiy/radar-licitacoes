import { z } from "zod";

/** Prefixo que marca a entrada de exemplo do arquivo-modelo: enquanto existir uma, o eval se recusa a rodar. */
export const MARCA_EXEMPLO = "SUBSTITUIR";

const arquivoDeEdital = z
  .string()
  .regex(/^[\w.-]+\.json$/, "use só o nome do arquivo em evals/editais/, ex.: <id>.json");

/**
 * Uma pergunta de referência. Quem escreve é o Rafael: pergunta, resposta esperada, página e fatos-chave.
 * O código nunca ajusta nada disso para a nota subir.
 */
export const PerguntaEvalSchema = z
  .object({
    id: z.string().min(1),
    /** Arquivo em `evals/editais/` (gerado por `pnpm --filter @radar/evals exportar`). */
    editalArquivo: arquivoDeEdital,
    pergunta: z.string().min(3).max(500),
    /** A resposta correta em texto corrido. Fica no relatório para quem lê; a nota usa só os `fatosChave`. */
    respostaEsperada: z.string().min(1),
    /** Página do edital onde a resposta está. Nula só na pergunta sem resposta. */
    paginaEsperada: z.number().int().min(1).nullable(),
    /** Trechos que precisam aparecer na resposta (sem acento, sem maiúsculas, espaços normalizados). */
    fatosChave: z.array(z.string().min(1)),
    /** Verdadeiro se o edital NÃO responde: o certo é a IA dizer "não encontrei no edital". */
    semResposta: z.boolean(),
  })
  .superRefine((p, ctx) => {
    if (p.semResposta) {
      if (p.paginaEsperada !== null)
        ctx.addIssue({ code: "custom", path: ["paginaEsperada"], message: "pergunta sem resposta não tem página" });
      return;
    }
    if (p.paginaEsperada === null)
      ctx.addIssue({ code: "custom", path: ["paginaEsperada"], message: "informe a página esperada" });
    if (p.fatosChave.length === 0)
      ctx.addIssue({ code: "custom", path: ["fatosChave"], message: "informe ao menos um fato-chave" });
  });

export type PerguntaEval = z.infer<typeof PerguntaEvalSchema>;

export const DatasetSchema = z
  .array(PerguntaEvalSchema)
  .min(1)
  .superRefine((perguntas, ctx) => {
    const vistos = new Set<string>();
    perguntas.forEach((p, i) => {
      if (vistos.has(p.id)) ctx.addIssue({ code: "custom", path: [i, "id"], message: `id repetido: ${p.id}` });
      vistos.add(p.id);
    });
  });

export type Dataset = z.infer<typeof DatasetSchema>;

const ehExemplo = (p: PerguntaEval): boolean =>
  [p.id, p.pergunta, p.respostaEsperada, p.editalArquivo, ...p.fatosChave].some((campo) =>
    campo.trim().toUpperCase().startsWith(MARCA_EXEMPLO),
  );

/** Ids das entradas de exemplo que ainda não foram substituídas. */
export function entradasDeExemplo(dataset: Dataset): string[] {
  return dataset.filter(ehExemplo).map((p) => p.id);
}

export class DatasetInvalidoError extends Error {
  override readonly name = "DatasetInvalidoError";
}

/** Valida o JSON do dataset e recusa o arquivo-modelo: a nota de uma pergunta de exemplo não diz nada. */
export function lerDataset(json: unknown): Dataset {
  const r = DatasetSchema.safeParse(json);
  if (!r.success) {
    const problemas = r.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`);
    throw new DatasetInvalidoError(`evals/dataset.json inválido:\n- ${problemas.join("\n- ")}`);
  }
  const exemplos = entradasDeExemplo(r.data);
  if (exemplos.length > 0) {
    throw new DatasetInvalidoError(
      `evals/dataset.json ainda tem entrada de exemplo (${exemplos.join(", ")}). ` +
        `Substitua pelas perguntas de referência escritas pelo Rafael (veja evals/README.md); o eval não roda com o modelo.`,
    );
  }
  return r.data;
}
