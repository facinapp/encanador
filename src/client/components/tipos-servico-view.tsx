/** Tipos de serviço: lista, criar e editar. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";
import { ErrorRetry, EmptyState, Skeleton, ScreenTitle, Card, OkBanner, BackButton } from "./ui";

type Tipo = {
  id: number; nome: string; descricao: string; area: string;
  pede_visita_tecnica: number; ativo: number;
};

const VAZIO = { nome: "", descricao: "", area: "hidraulica", pede_visita_tecnica: 1, ativo: 1 };

export function TiposServicoView() {
  const [lista, setLista] = useState<Tipo[]>([]);
  const [editando, setEditando] = useState<Tipo | null>(null);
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
      const r = await api<{ tipos_servico: Tipo[] }>("GET", "/api/owner/tipos-servico");
      setLista(r.tipos_servico ?? []);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os tipos de serviço.");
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

  function abrirEditar(t: Tipo) {
    setEditando(t);
    setCriando(false);
    setForm({
      nome: t.nome, descricao: t.descricao, area: t.area,
      pede_visita_tecnica: t.pede_visita_tecnica, ativo: t.ativo,
    });
    setOkMsg("");
  }

  async function salvar() {
    setErro("");
    setOkMsg("");
    setSalvando(true);
    try {
      if (editando) {
        await api("PUT", `/api/owner/tipos-servico/${editando.id}`, form);
        setOkMsg("Tipo atualizado.");
      } else {
        await api("POST", "/api/owner/tipos-servico", form);
        setOkMsg("Tipo criado.");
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

  if (criando || editando) {
    return (
      <div class="screen">
        <BackButton onClick={() => { setCriando(false); setEditando(null); }} />
        {erro && <ErrorRetry erro={erro} />}
        <ScreenTitle title={editando ? "Editar tipo" : "Novo tipo de serviço"} />
        <label class="label" for="tipoNome">Nome</label>
        <input id="tipoNome" class="field" value={form.nome} onInput={(e) => setForm({ ...form, nome: (e.target as HTMLInputElement).value })} placeholder="Ex.: Vazamento" />
        <label class="label" for="tipoDesc" style={{ marginTop: 12 }}>Descrição</label>
        <input id="tipoDesc" class="field" value={form.descricao} onInput={(e) => setForm({ ...form, descricao: (e.target as HTMLInputElement).value })} placeholder="O que cobre este serviço" />
        <label class="label" for="tipoArea" style={{ marginTop: 12 }}>Área</label>
        <select id="tipoArea" class="field" value={form.area} onChange={(e) => setForm({ ...form, area: (e.target as HTMLSelectElement).value })}>
          <option value="hidraulica">Hidráulica</option>
          <option value="eletrica">Elétrica</option>
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 16, fontWeight: 500 }}>
          <input type="checkbox" checked={form.pede_visita_tecnica === 1} onChange={(e) => setForm({ ...form, pede_visita_tecnica: (e.target as HTMLInputElement).checked ? 1 : 0 })} />
          Pede visita técnica
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12, fontWeight: 500 }}>
          <input type="checkbox" checked={form.ativo === 1} onChange={(e) => setForm({ ...form, ativo: (e.target as HTMLInputElement).checked ? 1 : 0 })} />
          Ativo na página pública
        </label>
        <button type="button" class="btn-primary" style={{ marginTop: 20 }} disabled={salvando || form.nome.trim().length < 2} onClick={salvar}>
          {salvando ? "Salvando..." : "Salvar"}
        </button>
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Tipos de serviço" subtitle="O que o cliente vê ao pedir um serviço." />
      {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
      {okMsg && <OkBanner>{okMsg}</OkBanner>}
      {carregando && lista.length === 0 && !erro && <Skeleton rows={3} />}
      <button type="button" class="btn-primary" style={{ marginBottom: 16 }} onClick={abrirNovo}>
        Novo tipo
      </button>
      {!carregando && lista.length === 0 && !erro && (
        <EmptyState
          title="Nenhum tipo cadastrado"
          body="Cadastre hidráulica e elétrica para o cliente escolher na página pública."
          actionLabel="Novo tipo"
          onAction={abrirNovo}
        />
      )}
      {lista.map((t) => (
        <Card key={t.id} as="button" onClick={() => abrirEditar(t)}>
          <div class="row-between">
            <p style={{ margin: 0, fontWeight: 600 }}>{t.nome}</p>
            <span class="muted-sm">{t.ativo === 1 ? "Ativo" : "Inativo"}</span>
          </div>
          <p class="muted" style={{ margin: "6px 0 0" }}>
            {t.area === "eletrica" ? "Elétrica" : "Hidráulica"}
            {t.pede_visita_tecnica === 1 ? " · visita técnica" : ""}
          </p>
          {t.descricao && <p class="muted-sm" style={{ margin: "4px 0 0" }}>{t.descricao}</p>}
        </Card>
      ))}
    </div>
  );
}
