import { readFileSync } from "node:fs";
import { MockAgent, fetch as undiciFetch } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PncpCliente } from "./cliente.js";
import { PncpIndisponivelError, PncpRequisicaoInvalidaError, PncpRespostaInvalidaError } from "./erros.js";
import { PaginaContratacoesSchema } from "./schemas.js";

const ORIGEM = "https://pncp.test";
const CAMINHO = "/api/consulta/v1/contratacoes/publicacao";
const fixture = PaginaContratacoesSchema.parse(
  JSON.parse(readFileSync(new URL("./__fixtures__/contratacoes.json", import.meta.url), "utf8")),
);
const [primeira, segunda] = fixture.data;
if (!primeira || !segunda) throw new Error("fixture deve ter 2 contratações");

function pagina(numero: number, total: number, itens = [primeira]) {
  return {
    data: itens,
    totalRegistros: total,
    totalPaginas: total,
    numeroPagina: numero,
    paginasRestantes: total - numero,
  };
}

let agent: MockAgent;
let esperas: number[];

function criarCliente(opcoes: { tentativas?: number; timeoutMs?: number } = {}) {
  return new PncpCliente({
    consultaUrl: `${ORIGEM}/api/consulta`,
    apiUrl: `${ORIGEM}/pncp-api`,
    uf: "SP",
    modalidade: 6,
    tentativas: opcoes.tentativas ?? 5,
    timeoutMs: opcoes.timeoutMs ?? 15_000,
    esperaBaseMs: 100,
    aleatorio: () => 1,
    esperar: (ms) => {
      esperas.push(ms);
      return Promise.resolve();
    },
    fetchFn: async (url, init) => {
      const r = await undiciFetch(url, { ...init, dispatcher: agent });
      return r as unknown as Response;
    },
  });
}

const dia = new Date("2026-12-03T00:00:00Z");

beforeEach(() => {
  agent = new MockAgent();
  agent.disableNetConnect();
  esperas = [];
});
afterEach(async () => {
  await agent.close();
});

describe("PncpCliente.buscarContratacoes", () => {
  it("percorre todas as páginas e junta os itens", async () => {
    const pool = agent.get(ORIGEM);
    for (const n of [1, 2, 3]) {
      pool
        .intercept({
          path: CAMINHO,
          query: {
            dataInicial: "20261203",
            dataFinal: "20261203",
            codigoModalidadeContratacao: "6",
            uf: "SP",
            pagina: String(n),
            tamanhoPagina: "50",
          },
        })
        .reply(200, pagina(n, 3, n === 2 ? [segunda] : [primeira]));
    }
    const itens = await criarCliente().buscarContratacoes(dia, dia);
    expect(itens).toHaveLength(3);
  });

  it("devolve lista vazia quando o PNCP responde 204", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: (p) => p.startsWith(CAMINHO), method: "GET" })
      .reply(204, "");
    expect(await criarCliente().buscarContratacoes(dia, dia)).toEqual([]);
  });

  it("tenta de novo depois de um 503 e devolve o resultado", async () => {
    const pool = agent.get(ORIGEM);
    const alvo = { path: (p: string) => p.startsWith(CAMINHO) };
    pool.intercept(alvo).reply(503, "fora do ar");
    pool.intercept(alvo).reply(200, pagina(1, 1));
    const itens = await criarCliente().buscarContratacoes(dia, dia);
    expect(itens).toHaveLength(1);
    expect(esperas).toEqual([100]);
  });

  it("tenta de novo depois de um 429", async () => {
    const pool = agent.get(ORIGEM);
    const alvo = { path: (p: string) => p.startsWith(CAMINHO) };
    pool.intercept(alvo).reply(429, "devagar");
    pool.intercept(alvo).reply(200, pagina(1, 1));
    expect(await criarCliente().buscarContratacoes(dia, dia)).toHaveLength(1);
  });

  it("desiste depois de 5 tentativas com erro claro, esperando mais a cada vez", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: (p) => p.startsWith(CAMINHO) })
      .reply(503, "fora do ar")
      .times(5);
    const erro = await criarCliente()
      .buscarContratacoes(dia, dia)
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(PncpIndisponivelError);
    expect(erro).toMatchObject({ tentativas: 5, ultimoStatus: 503 });
    expect(esperas).toEqual([100, 200, 400, 800]);
  });

  it("trata estouro de timeout como indisponibilidade e tenta de novo", async () => {
    const pool = agent.get(ORIGEM);
    const alvo = { path: (p: string) => p.startsWith(CAMINHO) };
    pool.intercept(alvo).reply(200, pagina(1, 1)).delay(300);
    pool.intercept(alvo).reply(200, pagina(1, 1));
    const itens = await criarCliente({ timeoutMs: 50 }).buscarContratacoes(dia, dia);
    expect(itens).toHaveLength(1);
    expect(esperas).toHaveLength(1);
  });

  it("não repete em 4xx que não seja 429", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: (p) => p.startsWith(CAMINHO) })
      .reply(400, "parâmetro inválido");
    const erro = await criarCliente()
      .buscarContratacoes(dia, dia)
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(PncpRequisicaoInvalidaError);
    expect(esperas).toEqual([]);
  });

  it("aponta o campo quando a resposta foge do schema", async () => {
    const quebrada = pagina(1, 1, [{ ...primeira, numeroControlePNCP: undefined } as never]);
    agent
      .get(ORIGEM)
      .intercept({ path: (p) => p.startsWith(CAMINHO) })
      .reply(200, quebrada);
    const erro = await criarCliente()
      .buscarContratacoes(dia, dia)
      .catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(PncpRespostaInvalidaError);
    expect((erro as PncpRespostaInvalidaError).campos[0]?.caminho).toBe("data.0.numeroControlePNCP");
    expect(esperas).toEqual([]);
  });
});

describe("PncpCliente.listarArquivos", () => {
  it("lista os arquivos de uma contratação", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: "/pncp-api/v1/orgaos/00394429000100/compras/2026/3254/arquivos" })
      .reply(200, [
        {
          sequencialDocumento: 1,
          titulo: "EDITAL.pdf",
          url: "https://pncp.test/pncp-api/v1/orgaos/00394429000100/compras/2026/3254/arquivos/1",
          statusAtivo: true,
          tipoDocumentoId: 2,
          tipoDocumentoNome: "Edital",
          dataPublicacaoPncp: "2026-12-03T04:00:06",
          campoNovoDoPncp: "tolerado",
        },
      ]);
    const arquivos = await criarCliente().listarArquivos("00394429000100", 2026, 3254);
    expect(arquivos.map((a) => a.titulo)).toEqual(["EDITAL.pdf"]);
  });
});
