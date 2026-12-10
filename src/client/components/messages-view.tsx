/** Mensagens manuais do dono com {nome}. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";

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
  const [detalhe, setDetalhe] = useState<null | {
    id: number; titulo: string; mensagem: string;
    envios: Array<{ id: number; cliente_name: string; mensagem: string; whatsapp_link: string; status: string }>;
  }>(null);

  async function carregar() {
    setErro("");
    try {
      const r = await api<{ mensagens: Mensagem[] }>("GET", "/api/mensagens");
      setLista(r.mensagens);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar as mensagens.");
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
    const r = await api<typeof detalhe & object>("GET", `/api/mensagens/${id}`);
    setDetalhe(r as NonNullable<typeof detalhe>);
  }

  async function marcarEnviado(mensagemId: number, envioId: number) {
    await api("POST", `/api/mensagens/${mensagemId}/envios/${envioId}/enviado`);
    await abrir(mensagemId);
    await carregar();
  }

  if (detalhe) {
    return (
      <div>
        <button class="btn-secondary" style={{ width: "auto", height: 40, padding: "0 12px" }} onClick={() => setDetalhe(null)}>
          Voltar
        </button>
        <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>{detalhe.titulo}</h1>
        {detalhe.envios.map((e) => (
          <div key={e.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
            <p style={{ margin: 0, fontWeight: 600 }}>{e.cliente_name}</p>
            <p style={{ margin: "6px 0", color: "#4A4640", fontSize: 14, whiteSpace: "pre-wrap" }}>{e.mensagem}</p>
            {e.status === "pendente" && e.whatsapp_link && (
              <div style={{ display: "flex", gap: 8 }}>
                <a class="btn-primary" style={{ textDecoration: "none", height: 40 }} href={e.whatsapp_link} target="_blank" rel="noreferrer">
                  Abrir WhatsApp
                </a>
                <button class="btn-secondary" style={{ height: 40 }} onClick={() => marcarEnviado(detalhe.id, e.id)}>
                  Marquei enviado
                </button>
              </div>
            )}
            {e.status === "enviado" && (
              <span class="pill" style={{ background: "#E3F1EA", color: "#0D4F2F" }}>Enviado</span>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Mensagens</h1>
      {erro && (
        <div style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <p style={{ margin: 0 }}>{erro}</p>
          <button class="btn-secondary" style={{ height: 40, marginTop: 10 }} onClick={carregar}>
            Tentar de novo
          </button>
        </div>
      )}
      <label class="label" for="titulo">Título</label>
      <input id="titulo" class="field" value={titulo} onInput={(e) => setTitulo((e.target as HTMLInputElement).value)} />
      <label class="label" for="msg" style={{ marginTop: 16 }}>Mensagem (use {"{nome}"})</label>
      <textarea
        id="msg"
        value={mensagem}
        onInput={(e) => setMensagem((e.target as HTMLTextAreaElement).value)}
        style={{
          width: "100%", minHeight: 100, borderRadius: 12, background: "#FAF8F4",
          border: "1px solid #B5AEA0", padding: 16, fontSize: 16, fontFamily: "inherit",
        }}
      />
      <button class="btn-primary" style={{ marginTop: 16 }} onClick={criar}>Criar mensagem</button>

      <h2 style={{ fontSize: 19, margin: "28px 0 12px" }}>Lista</h2>
      {lista.map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => abrir(m.id)}
          style={{
            display: "block", width: "100%", textAlign: "left", marginBottom: 10,
            padding: 16, borderRadius: 12, border: "1px solid #D4CEC2", background: "#FAF8F4",
            cursor: "pointer", fontFamily: "inherit",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>{m.titulo}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 13 }}>
            {m.enviados}/{m.envios} enviados
          </p>
        </button>
      ))}
    </div>
  );
}
