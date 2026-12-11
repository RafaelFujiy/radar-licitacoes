import { iniciarBancoDeTeste, type BancoDeTeste } from "@radar/db/testing";
import type { Prisma } from "@radar/db";
import { EditalDetalheSchema, ListarEditaisResponseSchema, type ListarEditaisResponse } from "@radar/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

let banco: BancoDeTeste;
let app: FastifyInstance;

function edital(n: number, extra: Partial<Prisma.EditalCreateInput> = {}): Prisma.EditalCreateInput {
  return {
    pncpId: `teste-${n}`,
    portalOrigem: "PNCP",
    linkOrigem: `https://exemplo.invalid/${n}`,
    orgao: `Órgão ${n}`,
    objeto: `Objeto ${n}`,
    modalidade: "Pregão Eletrônico",
    uf: "SP",
    valorEstimadoCentavos: 1_000_00n,
    dataPublicacao: new Date(Date.UTC(2026, 0, n, 12)),
    ...extra,
  };
}

async function listar(query = ""): Promise<ListarEditaisResponse> {
  const res = await app.inject({ method: "GET", url: `/editais${query}` });
  expect(res.statusCode).toBe(200);
  return ListarEditaisResponseSchema.parse(res.json());
}

const orgaos = (r: ListarEditaisResponse) => r.itens.map((i) => i.orgao);

beforeAll(async () => {
  banco = await iniciarBancoDeTeste();
  app = buildApp({ db: banco.db });
  // Publicados em janeiro de 2026, um por dia (o número é o dia).
  await banco.db.edital.createMany({
    data: [
      edital(1, { uf: "MG", modalidade: "Dispensa de Licitação" }),
      edital(2, { uf: "SP", portalOrigem: "ComprasGov", dataEncerramento: new Date("2026-12-17T11:29:00Z") }),
      edital(3, { uf: "RJ", statusProcessamento: "indexado" }),
      edital(4, { uf: "SP", statusProcessamento: "indexado", valorEstimadoCentavos: null }),
      edital(5, { uf: "MG", portalOrigem: "ComprasGov", modalidade: "Dispensa de Licitação" }),
    ],
  });
}, 120_000);

afterAll(async () => {
  await app?.close();
  await banco?.encerrar();
});

describe("GET /editais", () => {
  it("lista do mais recente para o mais antigo", async () => {
    const r = await listar();
    expect(orgaos(r)).toEqual(["Órgão 5", "Órgão 4", "Órgão 3", "Órgão 2", "Órgão 1"]);
    expect(r.proximoCursor).toBeNull();
  });

  it("devolve o valor em centavos como string e nulo quando sigiloso", async () => {
    const r = await listar("?limite=2");
    expect(r.itens.find((i) => i.orgao === "Órgão 4")?.valorEstimadoCentavos).toBeNull();
    expect(r.itens.find((i) => i.orgao === "Órgão 5")?.valorEstimadoCentavos).toBe("100000");
  });

  it("devolve o fim do prazo das propostas em ISO UTC e nulo quando o órgão não informa", async () => {
    const r = await listar();
    expect(r.itens.find((i) => i.orgao === "Órgão 2")?.dataEncerramento).toBe("2026-12-17T11:29:00.000Z");
    expect(r.itens.find((i) => i.orgao === "Órgão 1")?.dataEncerramento).toBeNull();
  });

  it("filtra por UF, sem diferenciar maiúsculas", async () => {
    expect(orgaos(await listar("?uf=mg"))).toEqual(["Órgão 5", "Órgão 1"]);
  });

  it("filtra por portal de origem", async () => {
    expect(orgaos(await listar("?portalOrigem=ComprasGov"))).toEqual(["Órgão 5", "Órgão 2"]);
  });

  it("filtra por modalidade", async () => {
    expect(orgaos(await listar("?modalidade=Dispensa%20de%20Licita%C3%A7%C3%A3o"))).toEqual(["Órgão 5", "Órgão 1"]);
  });

  it("filtra por status de processamento", async () => {
    expect(orgaos(await listar("?status=indexado"))).toEqual(["Órgão 4", "Órgão 3"]);
  });

  it("filtra por período, com o dia final inclusive quando vem só a data", async () => {
    expect(orgaos(await listar("?publicadoDe=2026-01-02&publicadoAte=2026-01-04"))).toEqual([
      "Órgão 4",
      "Órgão 3",
      "Órgão 2",
    ]);
  });

  it("aceita instante ISO no período", async () => {
    const r = await listar("?publicadoDe=2026-01-03T12:00:00Z&publicadoAte=2026-01-03T12:00:00Z");
    expect(orgaos(r)).toEqual(["Órgão 3"]);
  });

  it("combina filtros com 'e'", async () => {
    expect(orgaos(await listar("?uf=SP&status=indexado"))).toEqual(["Órgão 4"]);
    expect(orgaos(await listar("?uf=MG&portalOrigem=ComprasGov&publicadoDe=2026-01-02"))).toEqual(["Órgão 5"]);
  });

  it("devolve lista vazia quando nada casa", async () => {
    const r = await listar("?uf=AC");
    expect(r).toEqual({ itens: [], proximoCursor: null });
  });

  it("percorre as páginas pelo cursor sem repetir nem perder item", async () => {
    const vistos: string[] = [];
    let cursor: string | null = null;
    let paginas = 0;
    do {
      const r: ListarEditaisResponse = await listar(`?limite=2${cursor ? `&cursor=${cursor}` : ""}`);
      vistos.push(...orgaos(r));
      cursor = r.proximoCursor;
      paginas++;
    } while (cursor);

    expect(paginas).toBe(3);
    expect(vistos).toEqual(["Órgão 5", "Órgão 4", "Órgão 3", "Órgão 2", "Órgão 1"]);
  });

  it("mantém os filtros ao avançar pelo cursor", async () => {
    const primeira = await listar("?uf=SP&limite=1");
    expect(orgaos(primeira)).toEqual(["Órgão 4"]);
    const segunda = await listar(`?uf=SP&limite=1&cursor=${primeira.proximoCursor}`);
    expect(orgaos(segunda)).toEqual(["Órgão 2"]);
    expect(segunda.proximoCursor).toBeNull();
  });

  it("desempata pelo id quando a data de publicação é igual", async () => {
    const mesmoInstante = new Date(Date.UTC(2025, 5, 1, 12));
    await banco.db.edital.createMany({
      data: [10, 11, 12].map((n) => edital(n, { orgao: `Empate ${n}`, uf: "PR", dataPublicacao: mesmoInstante })),
    });
    const vistos: string[] = [];
    let cursor: string | null = null;
    do {
      const r: ListarEditaisResponse = await listar(`?uf=PR&limite=1${cursor ? `&cursor=${cursor}` : ""}`);
      vistos.push(...orgaos(r));
      cursor = r.proximoCursor;
    } while (cursor);
    expect([...vistos].sort()).toEqual(["Empate 10", "Empate 11", "Empate 12"]);
  });

  it("respeita o limite e informa que há próxima página", async () => {
    const r = await listar("?limite=3");
    expect(r.itens).toHaveLength(3);
    expect(r.proximoCursor).not.toBeNull();
  });

  it.each([
    ["limite acima do máximo (100)", "?limite=101"],
    ["limite zero", "?limite=0"],
    ["UF inválida", "?uf=SPX"],
    ["status desconhecido", "?status=qualquer"],
    ["data inválida", "?publicadoDe=ontem"],
    ["cursor que a API não emitiu", "?cursor=lixo"],
  ])("responde 400 para %s", async (_nome, query) => {
    const res = await app.inject({ method: "GET", url: `/editais${query}` });
    expect(res.statusCode).toBe(400);
  });

  it("aceita o limite máximo", async () => {
    expect((await app.inject({ method: "GET", url: "/editais?limite=100" })).statusCode).toBe(200);
  });
});

describe("GET /editais/:id", () => {
  async function criar(
    n: number,
    documentos: { nome: string; status: "extraido" | "erro"; motivoErro?: "PDF_SEM_TEXTO" }[],
  ) {
    return banco.db.edital.create({
      data: {
        ...edital(100 + n),
        documentos: {
          create: documentos.map((d, i) => ({ urlOrigem: `https://arquivos.test/${n}-${i}.pdf`, ...d })),
        },
      },
      include: { documentos: true },
    });
  }

  it("devolve o edital, os documentos com status e motivo, e indexado = false sem trechos", async () => {
    const criado = await criar(1, [
      { nome: "edital.pdf", status: "extraido" },
      { nome: "anexo.pdf", status: "erro", motivoErro: "PDF_SEM_TEXTO" },
    ]);

    const res = await app.inject({ method: "GET", url: `/editais/${criado.id}` });

    expect(res.statusCode).toBe(200);
    const corpo = EditalDetalheSchema.parse(res.json());
    expect(corpo).toMatchObject({
      id: criado.id,
      orgao: "Órgão 101",
      linkOrigem: "https://exemplo.invalid/101",
      indexado: false,
    });
    expect(corpo.documentos.map((d) => [d.nome, d.status, d.motivoErro])).toEqual([
      ["edital.pdf", "extraido", null],
      ["anexo.pdf", "erro", "PDF_SEM_TEXTO"],
    ]);
  });

  it("marca indexado = true quando há ao menos um trecho", async () => {
    const criado = await criar(2, [{ nome: "edital.pdf", status: "extraido" }]);
    await banco.db.$executeRaw`
      INSERT INTO chunks (id, documento_id, pagina, ordem, conteudo, tokens)
      VALUES (gen_random_uuid(), ${criado.documentos[0]!.id}::uuid, 1, 0, 'texto', 1)`;

    const corpo = EditalDetalheSchema.parse((await app.inject({ method: "GET", url: `/editais/${criado.id}` })).json());

    expect(corpo.indexado).toBe(true);
  });

  it.each([
    ["inexistente", "019b0000-0000-7000-8000-000000000000"],
    ["que não é UUID", "abc"],
  ])("responde 404 para id %s", async (_nome, id) => {
    expect((await app.inject({ method: "GET", url: `/editais/${id}` })).statusCode).toBe(404);
  });
});
