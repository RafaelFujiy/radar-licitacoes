import { CabecalhoEdital } from "@/components/edital/cabecalho-edital";
import { ChatEdital } from "@/components/edital/chat-edital";
import { ListaDocumentos } from "@/components/edital/lista-documentos";
import { Button } from "@/components/ui/button";
import { buscarEdital } from "@/lib/editais";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Edital · Radar de Licitações" };

/** Server component: busca o edital na api e entrega o chat (client component) já sabendo se o edital está indexado. */
export default async function EditalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const edital = await buscarEdital(id);
  if (!edital) notFound();

  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-6 py-12">
      <Button asChild variant="ghost" size="sm" className="justify-self-start">
        <Link href="/editais">← Editais</Link>
      </Button>
      <CabecalhoEdital edital={edital} />
      <ListaDocumentos documentos={edital.documentos} />
      <ChatEdital editalId={edital.id} linkOrigem={edital.linkOrigem} indexado={edital.indexado} />
    </main>
  );
}
