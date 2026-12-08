import { criarModelos, criarServicoIa, type IaConfig } from "@radar/ai";
import { carregarPrompt, ehNaoEncontrei, gerarResposta, K_PADRAO, PROMPT_VERSAO } from "@radar/api/perguntas";
import { iniciarBancoDeTeste } from "@radar/db/testing";
import { indexarDocumento, OPCOES_PADRAO } from "@radar/worker/indexacao";
import type { PerguntaEval } from "./dataset.js";
import type { EditalExportado } from "./edital.js";
import { avaliar, resumir, type Medida } from "./metricas.js";
import type { ResultadoEval } from "./resultado.js";

/** Textos por chamada de embedding: o mesmo padrão do worker (`INDEXACAO_LOTE_EMBEDDINGS`). */
const LOTE_EMBEDDINGS = 100;

export interface EntradaExecucao {
  dataset: PerguntaEval[];
  /** Editais exportados, pelo nome do arquivo em `evals/editais/`. */
  editais: Map<string, EditalExportado>;
  ia: IaConfig;
  log: (mensagem: string) => void;
}

/**
 * Roda o pipeline de verdade num Postgres descartável (Testcontainers + migrations):
 * 1. carrega as páginas dos editais, como se o worker já as tivesse extraído;
 * 2. indexa com o mesmo chunker e o mesmo embedding real do worker (`indexarDocumento`);
 * 3. faz cada pergunta pelo mesmo caminho da rota (`gerarResposta`: busca híbrida, prompt versionado, citações conferidas).
 * Todo custo cai em `uso_ia`, com o teto diário ligado.
 */
export async function executarEval({ dataset, editais, ia: iaConfig, log }: EntradaExecucao): Promise<ResultadoEval> {
  log("subindo Postgres descartável...");
  const banco = await iniciarBancoDeTeste();
  try {
    const { db } = banco;
    const modelos = criarModelos(iaConfig);
    const ia = criarServicoIa({
      db,
      modelos,
      tetoDiarioMicrodolares: iaConfig.IA_TETO_DIARIO_MICRODOLARES,
      log: (nivel, msg) => log(`[ia ${nivel}] ${msg}`),
    });

    const arquivosUsados = [...new Set(dataset.map((p) => p.editalArquivo))];
    const editalIdPorArquivo = new Map<string, string>();
    /** id do documento no banco descartável → nome em `evals/editais/`: as citações trazem o id. */
    const nomeDoDocumento = new Map<string, string>();
    let custoIndexacao = 0n;
    for (const arquivo of arquivosUsados) {
      const edital = editais.get(arquivo);
      if (!edital) throw new Error(`Edital ${arquivo} não foi carregado.`);
      const criado = await db.edital.create({
        data: {
          pncpId: `eval-${edital.id}`,
          portalOrigem: "eval",
          linkOrigem: `eval://${edital.id}`,
          orgao: edital.orgao,
          objeto: edital.objeto,
          modalidade: "eval",
          uf: "SP",
          dataPublicacao: new Date(),
        },
        select: { id: true },
      });
      editalIdPorArquivo.set(arquivo, criado.id);
      for (const [i, documento] of edital.documentos.entries()) {
        const doc = await db.documento.create({
          data: {
            editalId: criado.id,
            urlOrigem: `eval://${edital.id}/${i}`,
            nome: documento.nome,
            totalPaginas: documento.paginas.length,
            status: "extraido",
            paginas: { create: documento.paginas },
          },
          select: { id: true },
        });
        nomeDoDocumento.set(doc.id, documento.nome);
        log(`indexando ${arquivo} / ${documento.nome} (${documento.paginas.length} páginas)...`);
        const r = await indexarDocumento(doc.id, {
          db,
          ia,
          chunker: OPCOES_PADRAO,
          loteEmbeddings: LOTE_EMBEDDINGS,
          log: () => undefined,
        });
        if (r.resultado !== "indexado")
          throw new Error(`Documento ${documento.nome} não foi indexado (${r.resultado}).`);
        custoIndexacao += r.custoMicrodolares;
      }
    }

    const prompt = carregarPrompt("responder-edital", PROMPT_VERSAO);
    const avaliacoes = [];
    const medidas: Medida[] = [];
    const perguntas: ResultadoEval["perguntas"] = [];
    for (const p of dataset) {
      const editalId = editalIdPorArquivo.get(p.editalArquivo);
      if (!editalId) throw new Error(`Edital ${p.editalArquivo} não foi carregado.`);
      log(`pergunta ${p.id}...`);
      const inicio = performance.now();
      const gerada = await gerarResposta({ db, ia }, prompt, K_PADRAO, editalId, p.pergunta);
      const latenciaMs = Math.round(performance.now() - inicio);
      const citacoes = gerada.limpa.citacoes.map((c) => ({
        documento: nomeDoDocumento.get(c.documentoId) ?? c.documentoId,
        pagina: c.pagina,
      }));
      const avaliacao = avaliar(p, {
        resposta: gerada.limpa.texto,
        citacoes,
        recusou: ehNaoEncontrei(gerada.limpa.texto),
      });
      const custoMicrodolares = Number(gerada.custoEmbedding + gerada.custoChat);
      avaliacoes.push(avaliacao);
      medidas.push({ custoMicrodolares, latenciaMs });
      perguntas.push({
        ...avaliacao,
        resposta: gerada.limpa.texto,
        citacoes,
        custoMicrodolares,
        latenciaMs,
      });
    }

    return {
      geradoEm: new Date().toISOString(),
      promptVersao: prompt.versao,
      modeloChat: modelos.chat.nome,
      modeloEmbedding: modelos.embedding.nome,
      resumo: resumir(avaliacoes, medidas),
      custoIndexacaoMicrodolares: Number(custoIndexacao),
      perguntas,
    };
  } finally {
    await banco.encerrar();
  }
}
