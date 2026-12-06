import { Button } from "@/components/ui/button";
import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">Radar de Licitações</h1>
      <p className="mt-4 text-zinc-600">
        Encontra editais no PNCP, lê os PDFs com IA e diz em quais licitações vale a pena entrar.
      </p>
      <Button asChild className="mt-6">
        <Link href="/editais">Ver editais</Link>
      </Button>
    </main>
  );
}
