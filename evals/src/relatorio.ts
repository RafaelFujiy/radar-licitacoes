import type { PerguntaEval } from "./dataset.js";
import { passouNoLimiar } from "./metricas.js";
import type { ResultadoEval } from "./resultado.js";

const pct = (f: number | null): string => (f === null ? "—" : `${(f * 100).toFixed(1)}%`);
const usd = (micro: number): string => `US$ ${(micro / 1_000_000).toFixed(5)}`;
const seg = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;
const marca = (v: boolean | null): string => (v === null ? "—" : v ? "✅" : "❌");

/** Diferença assinada com a unidade: `+10.0 pp`, `-0.00012`, `±0`. */
function delta(atual: number, anterior: number, formatar: (n: number) => string): string {
  const d = atual - anterior;
  if (d === 0) return "sem mudança";
  return `${d > 0 ? "+" : "−"}${formatar(Math.abs(d))}`;
}

export interface MudancaDePergunta {
  id: string;
  antes: boolean | null;
  agora: boolean | null;
}

/** Perguntas cujo resultado mudou desde a rodada anterior (`null` = a pergunta não existia numa das rodadas). */
export function mudancas(atual: ResultadoEval, anterior: ResultadoEval | null): MudancaDePergunta[] {
  if (!anterior) return [];
  const antes = new Map(anterior.perguntas.map((p) => [p.id, p.certa]));
  const agora = new Map(atual.perguntas.map((p) => [p.id, p.certa]));
  const ids = [...new Set([...antes.keys(), ...agora.keys()])];
  return ids
    .map((id) => ({ id, antes: antes.get(id) ?? null, agora: agora.get(id) ?? null }))
    .filter((m) => m.antes !== m.agora);
}

const descreverMudanca = (m: MudancaDePergunta): string => {
  if (m.antes === null) return `\`${m.id}\`: pergunta nova (${marca(m.agora)})`;
  if (m.agora === null) return `\`${m.id}\`: pergunta removida`;
  return `\`${m.id}\`: ${marca(m.antes)} → ${marca(m.agora)}`;
};

export interface EntradaRelatorio {
  resultado: ResultadoEval;
  anterior: ResultadoEval | null;
  dataset: PerguntaEval[];
  limiar: number;
}

/** O relatório em markdown: veredito, nota por pergunta, médias e a diferença para o `ultimo.json`. */
export function montarRelatorio({ resultado, anterior, dataset, limiar }: EntradaRelatorio): string {
  const r = resultado.resumo;
  const passou = passouNoLimiar(r.nota, limiar);
  const L: string[] = [];
  L.push("# Relatório do eval", "");
  L.push(
    passou
      ? `**✅ Aprovado:** nota ${pct(r.nota)} (${r.certas} de ${r.perguntas}), limiar ${pct(limiar)}.`
      : `**❌ Reprovado:** nota ${pct(r.nota)} (${r.certas} de ${r.perguntas}), abaixo do limiar de ${pct(limiar)}.`,
    "",
  );
  L.push(
    `Prompt \`${resultado.promptVersao}\` · chat \`${resultado.modeloChat}\` · embedding \`${resultado.modeloEmbedding}\``,
  );
  L.push(`Gerado em ${resultado.geradoEm}`, "");

  L.push("## Médias", "");
  L.push("| Métrica | Agora | Anterior | Diferença |", "| --- | --- | --- | --- |");
  const a = anterior?.resumo;
  const linha = (nome: string, agora: string, antes: string | null, dif: string | null) =>
    L.push(`| ${nome} | ${agora} | ${antes ?? "—"} | ${dif ?? "—"} |`);
  linha(
    "Nota (perguntas certas)",
    pct(r.nota),
    a ? pct(a.nota) : null,
    a ? delta(r.nota * 100, a.nota * 100, (n) => `${n.toFixed(1)} pp`) : null,
  );
  linha(
    "Acerto de página",
    pct(r.acertoPagina),
    a ? pct(a.acertoPagina) : null,
    a && r.acertoPagina !== null && a.acertoPagina !== null
      ? delta(r.acertoPagina * 100, a.acertoPagina * 100, (n) => `${n.toFixed(1)} pp`)
      : null,
  );
  linha("Recusa correta", pct(r.recusaCorreta), a ? pct(a.recusaCorreta) : null, null);
  linha(
    "Custo médio por pergunta",
    usd(r.custoMedioMicrodolares),
    a ? usd(a.custoMedioMicrodolares) : null,
    a ? delta(r.custoMedioMicrodolares, a.custoMedioMicrodolares, usd) : null,
  );
  linha(
    "Latência média por pergunta",
    seg(r.latenciaMediaMs),
    a ? seg(a.latenciaMediaMs) : null,
    a ? delta(r.latenciaMediaMs, a.latenciaMediaMs, seg) : null,
  );
  L.push(
    "",
    `Indexar os editais custou ${usd(resultado.custoIndexacaoMicrodolares)} (fora da média por pergunta).`,
    "",
  );

  L.push("## Diferença para a rodada anterior", "");
  if (!anterior) {
    L.push("Sem `ultimo.json`: esta é a primeira rodada guardada. Use `pnpm eval --salvar` para criá-lo.", "");
  } else {
    const ms = mudancas(resultado, anterior);
    L.push(`Anterior: ${anterior.geradoEm} (prompt \`${anterior.promptVersao}\`).`, "");
    L.push(
      ms.length === 0 ? "Nenhuma pergunta mudou de resultado." : ms.map((m) => `- ${descreverMudanca(m)}`).join("\n"),
      "",
    );
  }

  L.push("## Nota por pergunta", "");
  L.push(
    "| Pergunta | Certa | Resposta | Página | Recusa | Custo | Latência |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const p of resultado.perguntas) {
    L.push(
      `| \`${p.id}\` | ${marca(p.certa)} | ${marca(p.acertoResposta)} | ${marca(p.acertoPagina)} | ${marca(p.recusaCorreta)} | ${usd(p.custoMicrodolares)} | ${seg(p.latenciaMs)} |`,
    );
  }
  L.push("");

  const erradas = resultado.perguntas.filter((p) => !p.certa);
  if (erradas.length > 0) {
    L.push("## Perguntas erradas", "");
    for (const p of erradas) {
      const ref = dataset.find((d) => d.id === p.id);
      L.push(`### \`${p.id}\``, "");
      if (ref) {
        L.push(`- **Pergunta:** ${ref.pergunta}`);
        L.push(`- **Esperado:** ${ref.semResposta ? "não encontrei no edital" : ref.respostaEsperada}`);
        if (!ref.semResposta) L.push(`- **Fatos-chave:** ${ref.fatosChave.map((f) => `\`${f}\``).join(", ")}`);
        if (ref.paginaEsperada !== null)
          L.push(`- **Esperado em:** ${ref.documentoEsperado ?? "?"}, p. ${ref.paginaEsperada}`);
      }
      L.push(
        `- **Citado:** ${p.citacoes.length === 0 ? "nenhuma citação" : p.citacoes.map((c) => `${c.documento}, p. ${c.pagina}`).join("; ")}`,
      );
      L.push(`- **Resposta da IA:** ${p.resposta.replace(/\s+/g, " ")}`, "");
    }
  }
  return `${L.join("\n")}\n`;
}
