/** Casca do painel: autenticação, header e navegação. Telas em components/. */
import { useEffect, useState } from "preact/hooks";
import { api, getToken, setToken } from "./api";
import { LoginView } from "./components/login-view";
import { SettingsView } from "./components/settings-view";
import { MessagesView } from "./components/messages-view";
import { HojeView } from "./components/hoje-view";
import { SolicitacoesView } from "./components/solicitacoes-view";
import { OrcamentosView } from "./components/orcamentos-view";
import { VisitasView } from "./components/visitas-view";
import { TiposServicoView } from "./components/tipos-servico-view";
import { PrestadoresView } from "./components/prestadores-view";
import { ClientesView } from "./components/clientes-view";
import { CaixaView } from "./components/caixa-view";
import { MaisView } from "./components/mais-view";
import { PlanoAviso, PlanoView } from "./components/plano-view";
import { ErrorRetry, Skeleton } from "./components/ui";
import { NAV_PRINCIPAL, type Tela } from "./components/nav";

export function App() {
  const [logado, setLogado] = useState(false);
  const [checando, setChecando] = useState(true);
  const [erroBoot, setErroBoot] = useState("");
  const [tela, setTela] = useState<Tela>("hoje");
  const [nomeEmpresa, setNomeEmpresa] = useState("");

  async function checarSessao() {
    setErroBoot("");
    setChecando(true);
    try {
      const token = getToken();
      if (!token) {
        const s = await api<{ hasPin: boolean; accessConfigured?: boolean }>("GET", "/api/owner/status");
        if (!s.hasPin && !s.accessConfigured) setLogado(true);
        else setLogado(false);
      } else {
        setLogado(true);
      }
    } catch (e) {
      setErroBoot((e as Error).message || "Não foi possível abrir o painel.");
      setLogado(false);
    } finally {
      setChecando(false);
    }
  }

  useEffect(() => { checarSessao(); }, []);

  useEffect(() => {
    if (!logado) return;
    api<{ nome?: string }>("GET", "/api/settings", undefined, { timeoutMs: 8000 })
      .then((s) => setNomeEmpresa((s.nome || "").trim()))
      .catch(() => setNomeEmpresa(""));
  }, [logado]);

  if (checando) {
    return (
      <div class="panel-shell" style={{ padding: 20 }}>
        <Skeleton rows={2} />
      </div>
    );
  }
  if (erroBoot && !logado && !getToken()) {
    return (
      <div class="panel-shell" style={{ padding: 20 }}>
        <ErrorRetry erro={erroBoot} onRetry={checarSessao} />
        <LoginView onLogin={() => setLogado(true)} />
      </div>
    );
  }
  if (!logado) return <LoginView onLogin={() => setLogado(true)} />;

  return (
    <div class="panel-shell">
      <header class="panel-header">
        <div>
          <p class="brand-mark">facin</p>
          {nomeEmpresa && <p class="shop-chip">{nomeEmpresa}</p>}
        </div>
        <button
          type="button"
          class="btn-secondary header-sair"
          onClick={() => { setToken(null); setLogado(false); }}
        >
          Sair
        </button>
      </header>

      {tela !== "plano" && <PlanoAviso key={tela} onAbrir={() => setTela("plano")} />}

      <main class="panel-main" key={tela}>
        {tela === "hoje" && <HojeView />}
        {tela === "solicitacoes" && <SolicitacoesView />}
        {tela === "orcamentos" && <OrcamentosView />}
        {tela === "visitas" && <VisitasView />}
        {tela === "tipos" && <TiposServicoView />}
        {tela === "prestadores" && <PrestadoresView />}
        {tela === "clientes" && <ClientesView />}
        {tela === "caixa" && <CaixaView />}
        {tela === "mensagens" && <MessagesView />}
        {tela === "ajustes" && <SettingsView />}
        {tela === "plano" && <PlanoView />}
        {tela === "mais" && <MaisView onNavigate={setTela} />}
      </main>

      <nav class="panel-nav" aria-label="Navegação principal">
        {NAV_PRINCIPAL.map((item) => {
          const primaria = item.id === "hoje" || item.id === "solicitacoes" || item.id === "clientes";
          const ativo = tela === item.id || (item.id === "mais" && !primaria && tela !== "mais" && !["hoje", "solicitacoes", "clientes"].includes(tela));
          return (
            <button
              key={item.id}
              type="button"
              class={`nav-item${ativo ? " is-active" : ""}`}
              aria-current={ativo ? "page" : undefined}
              onClick={() => setTela(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
