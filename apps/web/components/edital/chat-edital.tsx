"use client";

import { RespostaComCitacoes } from "@/components/edital/resposta-com-citacoes";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  chatHabilitado,
  classificarErro,
  estadoDaProntidao,
  INTERVALO_PRONTIDAO_MS,
  MENSAGEM_AVISO,
  ROTULO_MOTIVO,
  type AvisoChat,
  type EstadoChat,
} from "@/lib/chat";
import { useChat } from "@ai-sdk/react";
import { PARTE_RESPOSTA, PERGUNTA_MAX, type PerguntarEditalResponse } from "@radar/shared";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

/** A mensagem do assistente traz, no fim, a parte `data-resposta` com o texto limpo e as citações conferidas. */
type Mensagem = UIMessage<unknown, { resposta: PerguntarEditalResponse }>;

const textoDe = (m: Mensagem) => m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");

export function ChatEdital({
  editalId,
  linkOrigem,
  indexado,
}: {
  editalId: string;
  linkOrigem: string;
  indexado: boolean;
}) {
  // Indexado: dá para perguntar já. Senão, começa "preparando" e a consulta de prontidão (sem IA) decide.
  const [estado, setEstado] = useState<EstadoChat>(indexado ? { tipo: "pronto" } : { tipo: "preparando" });
  const [aviso, setAviso] = useState<AvisoChat | null>(null);
  const [texto, setTexto] = useState("");
  const router = useRouter();

  const transport = useMemo(
    () =>
      new DefaultChatTransport<Mensagem>({
        api: `/api/editais/${editalId}/perguntas/stream`,
        // A api recebe só a pergunta; o histórico fica na tela (não há conversa de várias voltas).
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            pergunta: textoDe(messages.findLast((m) => m.role === "user") ?? ({ parts: [] } as unknown as Mensagem)),
          },
        }),
      }),
    [editalId],
  );
  const { messages, sendMessage, status, stop, regenerate, error, clearError } = useChat<Mensagem>({
    transport,
    onError: (err) => {
      const r = classificarErro(err.message);
      if ("estado" in r) setEstado(r.estado);
      else setAviso(r.aviso);
    },
  });

  // Edital em preparo: pergunta de novo a cada ~5 s se já dá para responder. É uma chamada leve, sem IA.
  useEffect(() => {
    if (estado.tipo !== "preparando") return;
    let ativo = true;
    const consultar = async () => {
      try {
        const res = await fetch(`/api/editais/${editalId}/prontidao`, { cache: "no-store" });
        const novo = estadoDaProntidao(res.status, await res.json().catch(() => null));
        if (!ativo || !novo) return;
        setEstado(novo);
        // Ficou pronto: a lista de documentos (renderizada no servidor) precisa mostrar o status novo.
        if (novo.tipo === "pronto") router.refresh();
      } catch {
        // Sem rede por um instante: a próxima volta tenta de novo.
      }
    };
    void consultar();
    const timer = setInterval(() => void consultar(), INTERVALO_PRONTIDAO_MS);
    return () => {
      ativo = false;
      clearInterval(timer);
    };
  }, [editalId, estado.tipo, router]);

  const ocupado = status === "submitted" || status === "streaming";
  // Da pergunta enviada até o primeiro pedaço de texto (busca + provedor): a tela mostra que está procurando.
  const ultimaMensagem = messages.at(-1);
  const aguardando = ocupado && (ultimaMensagem?.role !== "assistant" || textoDe(ultimaMensagem) === "");
  const habilitado = chatHabilitado(estado) && !ocupado;
  const aviso429 = aviso === "teto";

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const pergunta = texto.trim();
    if (!pergunta || !habilitado) return;
    setAviso(null);
    clearError();
    void sendMessage({ text: pergunta });
    setTexto("");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pergunte ao edital</CardTitle>
        <CardDescription>As respostas citam a página; clique nela para abrir o PDF ali.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {estado.tipo === "preparando" ? (
          <div role="status" className="rounded-lg border border-dashed p-3 text-sm">
            <p className="font-medium">Preparando o edital…</p>
            <p className="text-muted-foreground">
              Estamos lendo e indexando os documentos. Esta tela verifica sozinha e libera o chat quando terminar.
            </p>
          </div>
        ) : null}

        {estado.tipo === "sem_leitura" ? (
          <div role="alert" className="border-destructive/40 rounded-lg border p-3 text-sm">
            <p className="font-medium">Não foi possível ler os documentos deste edital.</p>
            {estado.motivos.length > 0 ? (
              <ul className="text-muted-foreground mt-1 list-disc pl-5">
                {estado.motivos.map((m) => (
                  <li key={m}>{ROTULO_MOTIVO[m]}</li>
                ))}
              </ul>
            ) : null}
            <p className="mt-2">
              Consulte o edital direto no{" "}
              <a href={linkOrigem} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                portal de origem
              </a>
              .
            </p>
          </div>
        ) : null}

        {messages.length > 0 ? (
          <ul className="grid gap-3">
            {messages.map((m, i) => {
              const final = m.parts.find((p) => p.type === PARTE_RESPOSTA);
              const ultima = i === messages.length - 1;
              // Mensagem do assistente ainda sem texto: o "Procurando no edital…" abaixo cobre essa espera.
              if (m.role === "assistant" && !final && textoDe(m) === "" && ultima && ocupado) return null;
              return (
                <li
                  key={m.id}
                  className={
                    m.role === "user" ? "bg-muted ml-8 rounded-lg p-3 text-sm" : "mr-8 rounded-lg border p-3 text-sm"
                  }
                >
                  {m.role === "user" ? (
                    <p className="whitespace-pre-wrap">{textoDe(m)}</p>
                  ) : final ? (
                    // O texto limpo da api substitui o que veio aos pedaços; as páginas viram link.
                    <RespostaComCitacoes resposta={final.data.resposta} citacoes={final.data.citacoes} />
                  ) : (
                    <>
                      <RespostaComCitacoes resposta={textoDe(m)} citacoes={[]} />
                      {!(ultima && ocupado) && textoDe(m) !== "" ? (
                        <p className="text-muted-foreground mt-2 text-xs">Resposta interrompida.</p>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
            {aguardando ? <li className="text-muted-foreground text-sm">Procurando no edital…</li> : null}
          </ul>
        ) : null}

        {aviso ? (
          <div
            role="alert"
            className="border-destructive/40 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
          >
            <p>{MENSAGEM_AVISO[aviso]}</p>
            {!aviso429 && error ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAviso(null);
                  void regenerate();
                }}
              >
                Tentar de novo
              </Button>
            ) : null}
          </div>
        ) : null}

        <form onSubmit={enviar} className="flex gap-2">
          <Input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={chatHabilitado(estado) ? "Ex.: qual o prazo de entrega?" : "Chat indisponível por enquanto"}
            maxLength={PERGUNTA_MAX}
            disabled={!chatHabilitado(estado)}
            aria-label="Sua pergunta sobre o edital"
          />
          {ocupado ? (
            <Button type="button" variant="outline" onClick={() => void stop()}>
              Parar
            </Button>
          ) : (
            <Button type="submit" disabled={!habilitado || texto.trim().length < 3}>
              Perguntar
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
