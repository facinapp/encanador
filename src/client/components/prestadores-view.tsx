/** Prestadores: lista, criar e editar técnicos. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";

type PrestadorRow = {
  id: number; name: string; email: string; area: string; color: string;
};

const VAZIO = { name: "", email: "", area: "hidraulica", color: "#12663D" };

export function PrestadoresView() {
  const [lista, setLista] = useState<PrestadorRow[]>([]);
  const [editando, setEditando] = useState<PrestadorRow | null>(null);
  const [form, setForm] = useState(VAZIO);
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const r = await api<{ prestadores: PrestadorRow[] }>("GET", "/api/owner/prestadores");
      setLista(r.prestadores ?? []);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os prestadores.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  function abrirNovo() {
    setCriando(true);
    setEditando(null);
    setForm(VAZIO);
    setOkMsg("");
  }

  function abrirEditar(p: PrestadorRow) {
    setEditando(p);
    setCriando(false);
    setForm({ name: p.name, email: p.email || "", area: p.area || "hidraulica", color: p.color || "#12663D" });
    setOkMsg("");
  }

  async function salvar() {
    setErro("");
    setOkMsg("");
    setSalvando(true);
    try {
      if (editando) {
        await api("PUT", `/api/owner/prestadores/${editando.id}`, form);
        setOkMsg("Prestador atualizado.");
      } else {
        await api("POST", "/api/owner/prestadores", form);
        setOkMsg("Prestador criado.");
      }
      setCriando(false);
      setEditando(null);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  function labelArea(area: string) {
    if (area === "ambas") return "Hidráulica e elétrica";
    if (area === "eletrica") return "Elétrica";
    return "Hidráulica";
  }

  if (criando || editando) {
    return (
      <div class="screen">
        <BackButton onClick={() => { setCriando(false); setEditando(null); }} />
        {erro && <ErrorRetry erro={erro} />}
        <ScreenTitle title={editando ? "Editar prestador" : "Novo prestador"} />
        <label class="label" for="prestNome">Nome</label>
        <input id="prestNome" class="field" value={form.name} onInput={(e) => setForm({ ...form, name: (e.target as HTMLInputElement).value })} placeholder="Nome do técnico" />
        <label class="label" for="prestEmail" style={{ marginTop: 12 }}>E-mail (opcional)</label>
        <input id="prestEmail" class="field" type="email" value={form.email} onInput={(e) => setForm({ ...form, email: (e.target as HTMLInputElement).value })} placeholder="tecnico@exemplo.com" />
        <label class="label" for="prestArea" style={{ marginTop: 12 }}>Área</label>
        <select id="prestArea" class="field" value={form.area} onChange={(e) => setForm({ ...form, area: (e.target as HTMLSelectElement).value })}>
          <option value="hidraulica">Hidráulica</option>
          <option value="eletrica">Elétrica</option>
          <option value="ambas">Hidráulica e elétrica</option>
        </select>
        <button type="button" class="btn-primary" style={{ marginTop: 20 }} disabled={salvando || form.name.trim().length < 2} onClick={salvar}>
          {salvando ? "Salvando..." : "Salvar"}
        </button>
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Prestadores" subtitle="Quem faz as visitas técnicas e as execuções." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {okMsg && <OkBanner>{okMsg}</OkBanner>}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={3} />}
      <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNovo}>
        Novo prestador
      </button>
      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhum prestador"
          body="Cadastre ao menos um técnico para agendar visitas."
          actionLabel="Novo prestador"
          onAction={abrirNovo}
        />
      )}
      {lista.map((p) => (
        <Card key={p.id} as="button" onClick={() => abrirEditar(p)}>
          <div class="row-between">
            <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
            <span style={{ width: 12, height: 12, borderRadius: 999, background: p.color || "#12663D", display: "inline-block" }} />
          </div>
          <p class="muted" style={{ margin: "6px 0 0" }}>{labelArea(p.area)}</p>
        </Card>
      ))}
    </div>
  );
}
