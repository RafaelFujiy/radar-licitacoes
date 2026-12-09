import { CartaoEdital } from "@/components/editais/cartao-edital";
import { FiltrosEditais } from "@/components/editais/filtros-editais";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { buscarEditais, montarQuery, type ParametrosUrl } from "@/lib/editais";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Editais · Radar de Licitações" };

/** Server component: busca na api a cada requisição; os filtros vivem na URL (`searchParams`). */
export default async function EditaisPage({ searchParams }: { searchParams: Promise<ParametrosUrl> }) {
  const params = await searchParams;
  const query = montarQuery(params);
  const { itens, proximoCursor } = await buscarEditais(query);

  // Mesma URL, só com o cursor da próxima página.
  const proxima = new URLSearchParams(query);
  if (proximoCursor) proxima.set("cursor", proximoCursor);

  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-6 py-12">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Editais</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Mais recentes primeiro. Copie o endereço para compartilhar o filtro.
        </p>
      </header>

      <FiltrosEditais params={params} />

      {itens.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="font-medium">Nenhum edital encontrado</p>
            <p className="text-muted-foreground mt-1 text-sm">
              Nenhum edital atende a esses filtros. Tente afrouxá-los.
            </p>
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-4">
          {itens.map((edital) => (
            <li key={edital.id}>
              <CartaoEdital edital={edital} />
            </li>
          ))}
        </ul>
      )}

      {proximoCursor ? (
        <div className="flex justify-end">
          <Button asChild variant="outline">
            <Link href={`/editais?${proxima.toString()}`}>Próxima página</Link>
          </Button>
        </div>
      ) : null}
    </main>
  );
}
