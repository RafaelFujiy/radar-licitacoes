import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { MockAgent, fetch as undiciFetch } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { comArquivoBaixado, type OpcoesDownload } from "./baixar.js";
import { DocumentoInvalidoError, DownloadFalhouError } from "./erros.js";
import { paragrafo, pdfComTexto, zip } from "./testes/pdfs.js";

const ORIGEM = "https://arquivos.test";
let agent: MockAgent;

function opcoes(extra: Partial<OpcoesDownload> = {}): OpcoesDownload {
  return {
    tamanhoMaxBytes: 1024 * 1024,
    timeoutMs: 5_000,
    fetchFn: (url, init) => undiciFetch(url, { ...init, dispatcher: agent }),
    ...extra,
  };
}

function temporarios(): string[] {
  return readdirSync(tmpdir()).filter((n) => n.startsWith("radar-doc-"));
}

beforeEach(() => {
  agent = new MockAgent();
  agent.disableNetConnect();
});
afterEach(async () => {
  await agent.close();
});

describe("comArquivoBaixado", () => {
  it("baixa o PDF, calcula o SHA-256 da leitura e apaga o arquivo temporário depois", async () => {
    const pdf = await pdfComTexto([paragrafo("luvas")]);
    agent.get(ORIGEM).intercept({ path: "/doc" }).reply(200, Buffer.from(pdf));
    const antes = temporarios().length;

    let caminho = "";
    const resultado = await comArquivoBaixado(`${ORIGEM}/doc`, opcoes(), (arquivo) => {
      caminho = arquivo.caminho;
      return Promise.resolve(arquivo);
    });

    expect(resultado.sha256).toBe(createHash("sha256").update(pdf).digest("hex"));
    expect(resultado.bytes).toBe(pdf.length);
    expect(caminho).not.toBe("");
    expect(temporarios()).toHaveLength(antes);
  });

  it("recusa ZIP/DOCX pelos bytes `PK`, mesmo com content-type e nome de PDF", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: "/edital.pdf" })
      .reply(200, Buffer.from(zip()), { headers: { "content-type": "application/pdf" } });

    const erro = await comArquivoBaixado(`${ORIGEM}/edital.pdf`, opcoes(), () => Promise.resolve(1)).catch(
      (e: unknown) => e,
    );

    expect(erro).toBeInstanceOf(DocumentoInvalidoError);
    expect((erro as DocumentoInvalidoError).motivo).toBe("FORMATO_NAO_SUPORTADO");
  });

  it("aborta o arquivo acima do limite sem tentar de novo e apaga o temporário", async () => {
    agent
      .get(ORIGEM)
      .intercept({ path: "/grande" })
      .reply(200, Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(5000)]));
    const antes = temporarios().length;

    const erro = await comArquivoBaixado(`${ORIGEM}/grande`, opcoes({ tamanhoMaxBytes: 2048 }), () =>
      Promise.resolve(1),
    ).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(DocumentoInvalidoError);
    expect((erro as DocumentoInvalidoError).motivo).toBe("DOWNLOAD_FALHOU");
    expect(temporarios()).toHaveLength(antes);
  });

  it("trata HTTP 5xx e 404 como falha de download repetível", async () => {
    agent.get(ORIGEM).intercept({ path: "/fora" }).reply(503, "fora");
    agent.get(ORIGEM).intercept({ path: "/sumiu" }).reply(404, "não existe");

    for (const caminho of ["/fora", "/sumiu"]) {
      await expect(comArquivoBaixado(`${ORIGEM}${caminho}`, opcoes(), () => Promise.resolve(1))).rejects.toBeInstanceOf(
        DownloadFalhouError,
      );
    }
  });

  it("trata erro de rede como falha de download repetível", async () => {
    agent.get(ORIGEM).intercept({ path: "/rede" }).replyWithError(new Error("ECONNRESET"));

    await expect(comArquivoBaixado(`${ORIGEM}/rede`, opcoes(), () => Promise.resolve(1))).rejects.toBeInstanceOf(
      DownloadFalhouError,
    );
  });
});
