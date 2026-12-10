/** Mensagens manuais do dono com {nome}. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, BackButton } from "./ui";

interface Mensagem {
  id: number;
  titulo: string;
  mensagem: string;
  envios: number;
  enviados: number;
}

export function MessagesView() {
  const [lista, setLista] = useState<Mensagem[]>([]);
  const [titulo, setTitulo] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [detalhe, setDetalhe] = useState<null | {
    id: number; titulo: string; mensagem: string;
    envios: Array<{ id: number; cliente_name: string; mensagem: string; whatsapp_link: string; status: string }>;
  }>(null);

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ mensagens: Mensagem[] }>("GET", "/api/mensagens");
      setLista(r.mensagens);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar as mensagens.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function criar() {
    setErro("");
    try {
      await api("POST", "/api/mensagens", { titulo, mensagem });
      setTitulo("");
      setMensagem("");
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function abrir(id: number) {
    setErro("");
    try {
      const r = await api<typeof detalhe & object>("GET", `/api/mensagens/${id}`);
      setDetalhe(r as NonNullable<typeof detalhe>);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function marcarEnviado(mensagemId: number, envioId: number) {
    await api("POST", `/api/mensagens/${mensagemId}/envios/${envioId}/enviado`);
    await abrir(mensagemId);
    await carregar();
  }

  if (detalhe) {
    return (
      <div class="screen">
        <BackButton onClick={() => setDetalhe(null)} />
        {erro && <ErrorRetry erro={erro} />}
        <h1 class="screen-h1" style={{ marginTop: 16 }}>{detalhe.titulo}</h1>
        {detalhe.envios.length === 0 && (
          <EmptyState title="Nenhum envio" body="Esta mensagem ainda não gerou envios para clientes." />
        )}
        {detalhe.envios.map((e) => (
          <Card key={e.id}>
            <p style={{ margin: 0, fontWeight: 600 }}>{e.cliente_name}</p>
            <p class="muted" style={{ margin: "6px 0", whiteSpace: "pre-wrap" }}>{e.mensagem}</p>
            {e.status === "pendente" && e.whatsapp_link && (
              <div class="btn-row">
                <a class="btn-primary" style={{ textDecoration: "none", height: 48 }} href={e.whatsapp_link} target="_blank" rel="noreferrer">
                  Abrir WhatsApp
                </a>
                <button type="button" class="btn-secondary" style={{ height: 48 }} onClick={() => marcarEnviado(detalhe.id, e.id)}>
                  Marquei enviado
                </button>
              </div>
            )}
            {e.status === "enviado" && (
              <span class="pill" style={{ background: "#E3F1EA", color: "#0D4F2F" }}>Enviado</span>
            )}
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Mensagens" subtitle="Avisos manuais com o nome do cliente." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={3} />}
      <label class="label" for="titulo">Título</label>
      <input id="titulo" class="field" value={titulo} onInput={(e) => setTitulo((e.target as HTMLInputElement).value)} />
      <label class="label" for="msg" style={{ marginTop: 16 }}>Mensagem (use {"{nome}"})</label>
      <textarea
        id="msg"
        value={mensagem}
        onInput={(e) => setMensagem((e.target as HTMLTextAreaElement).value)}
        class="field-area"
      />
      <button type="button" class="btn-primary" style={{ marginTop: 16 }} onClick={criar}>Criar mensagem</button>

      <h2 class="section-h">Lista</h2>
      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhuma mensagem ainda"
          body="Escreva um aviso com {nome} e envie para a lista de clientes."
        />
      )}
      {lista.map((m) => (
        <Card key={m.id} as="button" onClick={() => abrir(m.id)}>
          <p style={{ margin: 0, fontWeight: 600 }}>{m.titulo}</p>
          <p class="muted-sm" style={{ margin: "4px 0 0" }}>
            {m.enviados}/{m.envios} enviados
          </p>
        </Card>
      ))}
    </div>
  );
}
