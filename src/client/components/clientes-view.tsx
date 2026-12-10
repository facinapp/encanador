/** Clientes: lista, detalhe, criação e opt-out de WhatsApp. */
import { useEffect, useState } from "preact/hooks";
import { api, type Cliente, type Solicitacao } from "../api";
import { formatPhoneBR, digitsOnly, isValidPhoneBR } from "../../shared/format";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";
import { statusPill } from "./status";

export function ClientesView() {
  const [lista, setLista] = useState<Cliente[]>([]);
  const [selecionado, setSelecionado] = useState<number | null>(null);
  const [historico, setHistorico] = useState<Solicitacao[]>([]);
  const [erro, setErro] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", email: "", endereco_padrao: "" });

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ clientes: Cliente[] }>("GET", "/api/owner/clientes");
      setLista(r.clientes);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os clientes.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function abrir(id: number) {
    setSelecionado(id);
    setErro("");
    try {
      const r = await api<{ solicitacoes: Solicitacao[] }>("GET", `/api/owner/solicitacoes?cliente_id=${id}`);
      setHistorico(r.solicitacoes);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function toggleOptOut(c: Cliente) {
    try {
      await api("POST", `/api/owner/clientes/${c.id}/opt-out`, {
        nao_receber_whatsapp: !(c.nao_receber_whatsapp === 1),
      });
      await carregar();
      setOkMsg(c.nao_receber_whatsapp === 1 ? "WhatsApp reativado." : "Opt-out de WhatsApp marcado.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function criar() {
    setErro("");
    setOkMsg("");
    setSalvando(true);
    try {
      await api("POST", "/api/owner/clientes", {
        name: form.name.trim(),
        phone: digitsOnly(form.phone),
        email: form.email.trim(),
        endereco_padrao: form.endereco_padrao.trim(),
      });
      setOkMsg("Cliente cadastrado.");
      setForm({ name: "", phone: "", email: "", endereco_padrao: "" });
      setMostrarForm(false);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  if (selecionado) {
    const c = lista.find((x) => x.id === selecionado);
    return (
      <div class="screen">
        <BackButton onClick={() => { setSelecionado(null); setOkMsg(""); }} />
        {erro && <ErrorRetry erro={erro} />}
        {okMsg && <OkBanner>{okMsg}</OkBanner>}
        <h1 class="screen-h1" style={{ marginTop: 16 }}>{c?.name}</h1>
        <p class="font-mono muted" style={{ margin: 0 }}>{c?.phone}</p>
        {c?.email && <p class="muted-sm" style={{ margin: "4px 0 0" }}>{c.email}</p>}
        <p class="muted-sm" style={{ margin: "4px 0 0" }}>{c?.endereco_padrao}</p>
        {c && (
          <button type="button" class="btn-secondary" style={{ marginTop: 12, height: 48 }} onClick={() => toggleOptOut(c)}>
            {c.nao_receber_whatsapp === 1 ? "Reativar WhatsApp" : "Opt-out WhatsApp"}
          </button>
        )}
        <h2 class="section-h">Histórico</h2>
        {historico.length === 0 && (
          <EmptyState title="Sem pedidos" body="Quando este cliente pedir um serviço, o histórico aparece aqui." />
        )}
        {historico.map((s) => (
          <Card key={s.id}>
            <p style={{ margin: 0, fontWeight: 600 }} class="font-mono">{s.identifier}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>{s.tipo_servico_nome} · {statusPill(s.status).label}</p>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Clientes" subtitle="Quem já pediu ou foi cadastrado na empresa." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {okMsg && <OkBanner>{okMsg}</OkBanner>}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={4} />}

      {!mostrarForm ? (
        <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={() => setMostrarForm(true)}>
          Novo cliente
        </button>
      ) : (
        <Card>
          <h2 class="section-h" style={{ marginTop: 0 }}>Novo cliente</h2>
          <label class="label" for="cliNome">Nome</label>
          <input id="cliNome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} placeholder="Nome completo" />
          <label class="label" for="cliTel" style={{ marginTop: 12 }}>Telefone com DDD</label>
          <input
            id="cliTel"
            class="field"
            value={form.phone}
            onInput={(e) => setForm({ ...form, phone: formatPhoneBR((e.target as HTMLInputElement).value) })}
            placeholder="(81) 99999-0000"
            inputMode="tel"
          />
          <label class="label" for="cliEmail" style={{ marginTop: 12 }}>E-mail (opcional)</label>
          <input id="cliEmail" class="field" type="email" value={form.email} onInput={(e) => setForm({ ...form, email: (e.target as HTMLInputElement).value })} />
          <label class="label" for="cliEnd" style={{ marginTop: 12 }}>Endereço</label>
          <input id="cliEnd" class="field" value={form.endereco_padrao} onInput={(e) => setForm({ ...form, endereco_padrao: (e.target as HTMLInputElement).value })} placeholder="Rua, número, bairro" />
          <div class="btn-row" style={{ marginTop: 16 }}>
            <button
              type="button"
              class="btn-primary"
              disabled={salvando || form.name.trim().length < 2 || !isValidPhoneBR(digitsOnly(form.phone))}
              onClick={criar}
            >
              {salvando ? "Salvando..." : "Salvar cliente"}
            </button>
            <button type="button" class="btn-secondary" onClick={() => setMostrarForm(false)}>Cancelar</button>
          </div>
        </Card>
      )}

      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhum cliente ainda"
          body="Cadastre um cliente ou espere o primeiro pedido pela página pública."
          actionLabel="Novo cliente"
          onAction={() => setMostrarForm(true)}
        />
      )}
      {lista.map((c) => (
        <Card key={c.id} as="button" onClick={() => abrir(c.id)}>
          <p style={{ margin: 0, fontWeight: 600 }}>{c.name}</p>
          <p class="font-mono muted-sm" style={{ margin: "4px 0 0" }}>{c.phone}</p>
        </Card>
      ))}
    </div>
  );
}
