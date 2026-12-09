import { ConfigError } from "@radar/shared";
import { describe, expect, it } from "vitest";
import { loadWebConfig } from "./config";

describe("loadWebConfig", () => {
  it("usa a api local quando API_URL não está definida", () => {
    expect(loadWebConfig({}).API_URL).toBe("http://127.0.0.1:3001");
  });

  it("rejeita API_URL que não é uma URL http", () => {
    expect(() => loadWebConfig({ API_URL: "ftp://x" })).toThrow(ConfigError);
  });
});
