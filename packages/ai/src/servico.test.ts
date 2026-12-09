import { ConfigError } from "@radar/shared";
import { describe, expect, it, vi } from "vitest";
import { loadIaConfig } from "./config.js";
import { DIMENSAO_EMBEDDING } from "./precos.js";
import { criarModeloChat, criarModeloEmbedding, criarModelos, criarServicoIa, type BancoIa } from "./servico.js";
import { TetoDiarioAtingidoError } from "./teto.js";
import { criarModelosFalsos } from "./testing.js";

/** Banco em memória: só o que o serviço usa (`aggregate` e `create` de uso_ia). */
function bancoEmMemoria(gastoInicial = 0n) {
  const criados: Record<string, unknown>[] = [];
  const db = {
    usoIa: {
      aggregate: vi.fn(() => Promise.resolve({ _sum: { custoMicrodolares: gastoInicial } })),
      create: vi.fn(({ data }: { data: Record<string, unknown> }) => {
        criados.push(data);
        return Promise.resolve(data);
      }),
    },
  };
  return { db: db as unknown as BancoIa, criados, mock: db };
}

describe("serviço de IA com provedor falso", () => {
  it("gera embeddings de 1536 dimensões, determinísticos, e grava o uso", async () => {
    const { db, criados } = bancoEmMemoria();
    const { modelos } = criarModelosFalsos({
      provedor: "openai",
      nome: "text-embedding-3-small",
      tokensEmbedding: 500_000,
    });
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });

    const a = await ia.gerarEmbeddings(["pregão de luvas", "ata de registro"]);
    const b = await ia.gerarEmbeddings(["pregão de luvas"]);

    expect(a.vetores).toHaveLength(2);
    expect(a.vetores[0]).toHaveLength(DIMENSAO_EMBEDDING);
    expect(b.vetores[0]).toEqual(a.vetores[0]);
    expect(a.vetores[1]).not.toEqual(a.vetores[0]);
    expect(a.custoMicrodolares).toBe(10_000n); // 500 mil tokens a US$ 0,02/M
    expect(criados[0]).toMatchObject({
      operacao: "embedding",
      provedor: "openai",
      tokensEntrada: 500_000,
      tokensSaida: 0,
      custoMicrodolares: 10_000n,
    });
  });

  it("não chama o provedor com lista vazia", async () => {
    const { db, mock } = bancoEmMemoria();
    const { modelos, embedding } = criarModelosFalsos();
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 1 });
    expect(await ia.gerarEmbeddings([])).toEqual({ vetores: [], tokens: 0, custoMicrodolares: 0n });
    expect(embedding.doEmbedCalls).toHaveLength(0);
    expect(mock.usoIa.create).not.toHaveBeenCalled();
  });

  it("responde e grava os tokens reais do usage com o custo calculado", async () => {
    const { db, criados } = bancoEmMemoria();
    const { modelos } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      textoResposta: "Vale entrar.",
      tokensEntrada: 2_000_000,
      tokensSaida: 100_000,
    });
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });

    const r = await ia.responder({
      sistema: "Você analisa editais.",
      mensagens: [{ role: "user", content: "Vale a pena?" }],
    });

    expect(r.texto).toBe("Vale entrar.");
    expect(r).toMatchObject({ tokensEntrada: 2_000_000, tokensSaida: 100_000 });
    expect(r.custoMicrodolares).toBe(250_000n); // 0,20 + 0,05 dólares
    expect(criados[0]).toMatchObject({ operacao: "resposta", modelo: "claude-haiku-5-5", custoMicrodolares: 250_000n });
  });

  it("recusa a resposta sem chamar o provedor quando o teto do dia foi atingido", async () => {
    const { db, mock } = bancoEmMemoria(120_000n);
    const { modelos, chat } = criarModelosFalsos();
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });

    const erro = await ia
      .responder({ sistema: "s", mensagens: [{ role: "user", content: "oi" }] })
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(TetoDiarioAtingidoError);
    expect(erro).toMatchObject({ code: "TETO_DIARIO_ATINGIDO" });
    expect(chat.doGenerateCalls).toHaveLength(0);
    expect(mock.usoIa.create).not.toHaveBeenCalled();
  });

  it("recusa o embedding sem chamar o provedor quando o teto do dia foi atingido", async () => {
    const { db } = bancoEmMemoria(200_000n);
    const { modelos, embedding } = criarModelosFalsos();
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });
    await expect(ia.gerarEmbeddings(["x"])).rejects.toMatchObject({ code: "TETO_DIARIO_ATINGIDO" });
    expect(embedding.doEmbedCalls).toHaveLength(0);
  });

  it("recusa embedding com dimensão diferente de 1536", async () => {
    const { db } = bancoEmMemoria();
    const { modelos, embedding } = criarModelosFalsos();
    embedding.doEmbed = () => Promise.resolve({ embeddings: [[0.1, 0.2]], usage: { tokens: 1 }, warnings: [] });
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });
    await expect(ia.gerarEmbeddings(["x"])).rejects.toMatchObject({ code: "DIMENSAO_INVALIDA" });
  });

  it("responde em streaming: pedaços em ordem e uso real gravado no fim", async () => {
    const { db, criados } = bancoEmMemoria();
    const { modelos } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      pedacos: ["Vale ", "entrar ", "[p. 2]."],
      tokensEntrada: 2_000_000,
      tokensSaida: 100_000,
    });
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });

    const { textos, concluida } = await ia.responderStream({
      sistema: "s",
      mensagens: [{ role: "user", content: "Vale a pena?" }],
    });
    const recebidos: string[] = [];
    for await (const t of textos) recebidos.push(t);

    expect(recebidos).toEqual(["Vale ", "entrar ", "[p. 2]."]);
    expect(await concluida).toMatchObject({
      texto: "Vale entrar [p. 2].",
      interrompida: false,
      tokensEntrada: 2_000_000,
      tokensSaida: 100_000,
      custoMicrodolares: 250_000n,
    });
    expect(criados).toHaveLength(1);
    expect(criados[0]).toMatchObject({ operacao: "resposta", custoMicrodolares: 250_000n });
  });

  it("interrompido no meio: grava o que foi gerado, com tokens estimados", async () => {
    const { db, criados } = bancoEmMemoria();
    const controle = new AbortController();
    const { modelos } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      pedacos: ["primeiro pedaço ", "segundo pedaço"],
      antesDoPedaco: (i) => (i === 1 ? new Promise(() => undefined) : Promise.resolve()),
    });
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });

    const { textos, concluida } = await ia.responderStream({
      sistema: "s",
      mensagens: [{ role: "user", content: "oi" }],
      sinal: controle.signal,
    });
    const recebidos: string[] = [];
    for await (const t of textos) {
      recebidos.push(t);
      controle.abort(); // o cliente desiste depois do primeiro pedaço
    }

    expect(recebidos).toEqual(["primeiro pedaço "]);
    const r = await concluida;
    expect(r).toMatchObject({ texto: "primeiro pedaço ", interrompida: true, tokensSaida: 4 });
    expect(r.custoMicrodolares).toBeGreaterThan(0n);
    expect(criados).toHaveLength(1);
  });

  it("falha ao gravar uso_ia: o stream termina, o erro é logado sem prompt e o resultado avisa usoRegistrado = false", async () => {
    const { db, mock } = bancoEmMemoria();
    mock.usoIa.create.mockImplementation(() => Promise.reject(new Error("banco fora do ar")));
    const { modelos } = criarModelosFalsos({
      provedor: "anthropic",
      nome: "claude-haiku-5-5",
      pedacos: ["Vale ", "entrar."],
      tokensEntrada: 2_000_000,
      tokensSaida: 100_000,
    });
    const log = vi.fn();
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000, log });

    const { textos, concluida } = await ia.responderStream({
      sistema: "segredo-do-prompt",
      mensagens: [{ role: "user", content: "pergunta-secreta" }],
    });
    const recebidos: string[] = [];
    for await (const t of textos) recebidos.push(t);

    expect(recebidos).toEqual(["Vale ", "entrar."]);
    expect(await concluida).toMatchObject({ usoRegistrado: false, texto: "Vale entrar.", custoMicrodolares: 250_000n });
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("error", "falha ao gravar uso_ia", {
      tipo: "Error",
      operacao: "resposta",
      provedor: "anthropic",
      modelo: "claude-haiku-5-5",
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/segredo|banco fora/);
  });

  it("recusa o stream sem chamar o provedor quando o teto do dia foi atingido", async () => {
    const { db, mock } = bancoEmMemoria(120_000n);
    const { modelos, chat } = criarModelosFalsos();
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });
    await expect(
      ia.responderStream({ sistema: "s", mensagens: [{ role: "user", content: "oi" }] }),
    ).rejects.toBeInstanceOf(TetoDiarioAtingidoError);
    expect(chat.doStreamCalls).toHaveLength(0);
    expect(mock.usoIa.create).not.toHaveBeenCalled();
  });

  it("falha do provedor antes de gerar texto: o erro sobe e nada é gravado", async () => {
    const { db, mock } = bancoEmMemoria();
    const { modelos, chat } = criarModelosFalsos();
    chat.doStream = () => Promise.reject(new Error("provedor fora do ar"));
    const ia = criarServicoIa({ db, modelos, tetoDiarioMicrodolares: 120_000 });
    const { textos, concluida } = await ia.responderStream({
      sistema: "s",
      mensagens: [{ role: "user", content: "oi" }],
    });
    await expect(
      (async () => {
        for await (const t of textos) void t;
      })(),
    ).rejects.toThrow(/provedor fora do ar/);
    expect(await concluida).toMatchObject({ texto: "", interrompida: false, custoMicrodolares: 0n });
    expect(mock.usoIa.create).not.toHaveBeenCalled();
  });
});

describe("criarModelos", () => {
  const base = { OPENAI_API_KEY: "sk-ficticia", ANTHROPIC_API_KEY: "sk-ant-ficticia" };

  it("anthropic: chat no Haiku 5.5 e embedding na OpenAI", () => {
    const m = criarModelos(loadIaConfig(base));
    expect(m.chat).toMatchObject({ provedor: "anthropic", nome: "claude-haiku-5-5" });
    expect(m.embedding).toMatchObject({ provedor: "openai", nome: "text-embedding-3-small" });
  });

  it("ollama: chat no modelo local, mas embedding continua na OpenAI", () => {
    const m = criarModelos(
      loadIaConfig({ IA_PROVEDOR: "ollama", OPENAI_API_KEY: "sk-ficticia", OLLAMA_MODELO: "qwen3:4b" }),
    );
    expect(m.chat).toMatchObject({ provedor: "ollama", nome: "qwen3:4b" });
    expect(m.embedding).toMatchObject({ provedor: "openai", nome: "text-embedding-3-small" });
  });

  it("embedding sem OPENAI_API_KEY falha com o nome da variável", () => {
    expect(() => criarModeloEmbedding(loadIaConfig({ ANTHROPIC_API_KEY: "sk-ant-ficticia" }))).toThrow(
      /OPENAI_API_KEY/,
    );
    expect(() => criarModelos(loadIaConfig({ ANTHROPIC_API_KEY: "sk-ant-ficticia" }))).toThrow(ConfigError);
  });

  it("chat anthropic sem ANTHROPIC_API_KEY falha, mas o chat local (ollama) não precisa de chave", () => {
    expect(() => criarModeloChat(loadIaConfig({ OPENAI_API_KEY: "sk-ficticia" }))).toThrow(/ANTHROPIC_API_KEY/);
    expect(criarModeloChat(loadIaConfig({ IA_PROVEDOR: "ollama" })).provedor).toBe("ollama");
  });

  it("só com a chave da OpenAI dá para criar o embedding e o serviço (o worker de indexação)", () => {
    const embedding = criarModeloEmbedding(loadIaConfig({ OPENAI_API_KEY: "sk-ficticia", ANTHROPIC_API_KEY: "" }));
    expect(embedding).toMatchObject({ provedor: "openai", nome: "text-embedding-3-small" });
    const ia = criarServicoIa({ db: { usoIa: {} } as BancoIa, modelos: { embedding }, tetoDiarioMicrodolares: 1 });
    return expect(ia.responder({ sistema: "s", mensagens: [] })).rejects.toThrow(/sem o modelo de chat/);
  });

  it("falso: exige injetar os modelos de teste", () => {
    expect(() => criarModelos(loadIaConfig({ IA_PROVEDOR: "falso" }))).toThrow(/testing/);
  });
});
