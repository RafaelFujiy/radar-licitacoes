import { describe, expect, it } from "vitest";
import { exigirBancoLocal } from "./banco-local.js";

describe("exigirBancoLocal", () => {
  it("aceita o Postgres local", () => {
    expect(() => exigirBancoLocal("postgresql://radar:radar@127.0.0.1:5433/radar")).not.toThrow();
    expect(() => exigirBancoLocal("postgresql://radar:radar@localhost:5433/radar")).not.toThrow();
  });

  it("recusa banco que não é local, sem repetir a senha na mensagem", () => {
    const url = "postgresql://radar:segredo@db.exemplo.com:5432/radar";
    expect(() => exigirBancoLocal(url)).toThrow(/db\.exemplo\.com/);
    expect(() => exigirBancoLocal(url)).not.toThrow(/segredo/);
  });
});
