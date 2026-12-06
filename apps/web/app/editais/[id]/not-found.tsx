import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import Link from "next/link";

export default function EditalNaoEncontrado() {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Card>
        <CardContent className="grid justify-items-center gap-3 py-8 text-center">
          <p className="font-medium">Edital não encontrado</p>
          <p className="text-muted-foreground text-sm">O endereço pode estar errado, ou o edital saiu da base.</p>
          <Button asChild>
            <Link href="/editais">Voltar para os editais</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
