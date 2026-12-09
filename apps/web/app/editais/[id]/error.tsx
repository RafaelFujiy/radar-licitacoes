"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import Link from "next/link";

export default function ErroEdital({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <Card>
        <CardContent className="grid justify-items-center gap-3 py-8 text-center">
          <p className="font-medium">Não foi possível carregar o edital</p>
          <p className="text-muted-foreground text-sm">
            A api não respondeu como esperado. Tente de novo em instantes.
          </p>
          <div className="flex gap-2">
            <Button onClick={reset}>Tentar de novo</Button>
            <Button asChild variant="ghost">
              <Link href="/editais">Voltar para os editais</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
