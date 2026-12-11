import { expect, test } from "@playwright/test";
import { abrirBanco, criarEditalIndexado, criarEditalNaoIndexado } from "../src/dados.js";

const db = abrirBanco();
test.afterAll(async () => {
  await db.$disconnect();
});

test("da lista ao edital: pergunta, resposta em streaming e citação com a página", async ({ page }) => {
  const edital = await criarEditalIndexado(db);

  await page.goto("/editais");
  const cartao = page.locator("div[data-slot=card]", { has: page.getByRole("link", { name: edital.orgao }) });
  await expect(cartao.locator("dt:has-text('Propostas até') + dd")).toHaveText("17/12/2026, 08:29");
  await page.getByRole("link", { name: edital.orgao }).click();
  await expect(page).toHaveURL(`/editais/${edital.editalId}`);
  await expect(page.locator("dt:has-text('Propostas até') + dd")).toHaveText("17/12/2026, 08:29");

  await page.getByLabel("Sua pergunta sobre o edital").fill("Qual o prazo de entrega?");
  await page.getByRole("button", { name: "Perguntar" }).click();

  await expect(page.getByText("10 dias corridos")).toBeVisible();

  // A citação vira link para o PDF na página citada. O teste não abre o PDF: só confere o endereço.
  const citacao = page.getByRole("link", { name: "1", exact: true });
  await expect(citacao).toBeVisible();
  await expect(citacao).toHaveAttribute("href", `/api/documentos/${edital.documentoId}/arquivo#page=1`);
});

test("edital não indexado: a tela mostra que está indexando e não deixa perguntar", async ({ page, request }) => {
  const edital = await criarEditalNaoIndexado(db);

  await page.goto(`/editais/${edital.editalId}`);
  // Sem data de encerramento, o prazo das propostas aparece como "—".
  await expect(page.locator("dt:has-text('Propostas até') + dd")).toHaveText("—");
  await expect(page.getByText("Preparando o edital…")).toBeVisible();
  await expect(page.getByLabel("Sua pergunta sobre o edital")).toBeDisabled();

  // Pergunta direto pelo proxy da web: a api responde 409 "indexando" (e pede a indexação, que nenhum worker atende).
  const resposta = await request.post(`/api/editais/${edital.editalId}/perguntas/stream`, {
    data: { pergunta: "Qual o prazo de entrega?" },
  });
  expect(resposta.status()).toBe(409);
  expect(await resposta.json()).toEqual({ status: "indexando" });
});
