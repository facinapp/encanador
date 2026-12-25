/** Login do dono: marca facin, nome do negócio, Conta/PIN e recuperação. */
import { useEffect, useState } from "preact/hooks";
import { api, setToken, tenantFromLocation, getTenant } from "../api";

export function LoginView({ onLogin }: { onLogin: () => void }) {
  const [modo, setModo] = useState<"conta" | "pin">("conta");
  const [erroConta, setErroConta] = useState("");
  const [erroPin, setErroPin] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [nomeNegocio, setNomeNegocio] = useState("");

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [nomeEmpresa, setNomeEmpresa] = useState("");
  const [cadastro, setCadastro] = useState(false);
  const [mostrarRecuperacao, setMostrarRecuperacao] = useState(false);

  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [criarPin, setCriarPin] = useState(false);

  useEffect(() => {
    const tenant = tenantFromLocation() || getTenant();
    if (!tenant) return;
    api<{ nome?: string }>("GET", "/api/public/loja")
      .then((loja) => setNomeNegocio((loja.nome || "").trim()))
      .catch(() => setNomeNegocio(""));
  }, []);

  function trocarModo(proximo: "conta" | "pin") {
    setModo(proximo);
    setErroConta("");
    setErroPin("");
    setMostrarRecuperacao(false);
  }

  async function entrarConta() {
    setErroConta("");
    setEnviando(true);
    try {
      const path = cadastro ? "/api/auth/cadastro" : "/api/auth/login";
      const body = cadastro
        ? { email, senha, nome_empresa: nomeEmpresa }
        : { email, senha };
      const res = await api<{ token: string; tenant: string }>("POST", path, body);
      setToken(res.token, res.tenant);
      onLogin();
    } catch (e) {
      setErroConta((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function entrarPin() {
    setErroPin("");
    if (criarPin) {
      if (pin.length < 6) { setErroPin("O PIN novo precisa de pelo menos 6 dígitos."); return; }
      if (pin !== pin2) { setErroPin("Os PINs não conferem."); return; }
    }
    setEnviando(true);
    try {
      if (criarPin) {
        await api("POST", "/api/owner/setup", { pin });
      }
      const res = await api<{ token: string; tenant: string }>("POST", "/api/owner/login", { pin });
      setToken(res.token, res.tenant);
      onLogin();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes("Nenhum PIN criado")) {
        setCriarPin(true);
        setErroPin("Crie o PIN de acesso do painel (6 a 8 dígitos). Só a primeira vez.");
      } else {
        setErroPin(msg);
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div class="login-shell">
      <div class="login-hero-band" aria-hidden="true" />
      <div class="login-card">
        <p class="brand-mark">facin</p>
        {nomeNegocio ? (
          <p class="login-shop">{nomeNegocio}</p>
        ) : (
          <p class="login-shop-muted">Área do dono</p>
        )}
        <h1 class="login-title">Entrar no painel</h1>
        <p class="login-lead">
          Use a conta da empresa ou o PIN do painel. Os dois caminhos ficam separados.
        </p>

        <div class="login-tabs" role="tablist" aria-label="Forma de entrada">
          <button
            type="button"
            role="tab"
            aria-selected={modo === "conta"}
            class={`login-tab${modo === "conta" ? " is-active" : ""}`}
            onClick={() => trocarModo("conta")}
          >
            Conta
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={modo === "pin"}
            class={`login-tab${modo === "pin" ? " is-active" : ""}`}
            onClick={() => trocarModo("pin")}
          >
            PIN
          </button>
        </div>

        {modo === "conta" && (
          <div role="tabpanel">
            {erroConta && <p class="error-box" role="alert">{erroConta}</p>}
            {cadastro && (
              <>
                <label class="label" for="nomeEmpresa">Nome da empresa</label>
                <input
                  id="nomeEmpresa"
                  class="field"
                  value={nomeEmpresa}
                  onInput={(e) => setNomeEmpresa((e.target as HTMLInputElement).value)}
                  placeholder="Ex.: Hidráulica Norte"
                />
              </>
            )}
            <label class="label" for="email" style={{ marginTop: cadastro ? 16 : 0 }}>E-mail</label>
            <input
              id="email"
              class="field"
              type="email"
              inputMode="email"
              autocomplete="username"
              value={email}
              onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
              placeholder="você@exemplo.com"
            />
            <label class="label" for="senha" style={{ marginTop: 16 }}>Senha</label>
            <input
              id="senha"
              class="field"
              type="password"
              autocomplete={cadastro ? "new-password" : "current-password"}
              value={senha}
              onInput={(e) => setSenha((e.target as HTMLInputElement).value)}
              placeholder="Sua senha"
              onKeyDown={(e) => { if (e.key === "Enter") entrarConta(); }}
            />
            {!cadastro && (
              <button
                type="button"
                class="link-btn"
                style={{ marginTop: 10, textAlign: "left" }}
                onClick={() => setMostrarRecuperacao(!mostrarRecuperacao)}
              >
                Esqueceu a senha?
              </button>
            )}
            {mostrarRecuperacao && !cadastro && (
              <div class="recovery-box" role="note">
                <p style={{ margin: 0 }}>
                  Entre pela aba PIN se o painel já tiver PIN. Se não tiver, crie o PIN na aba PIN
                  (primeira vez) e use-o até redefinir a senha com quem administra o facin.
                </p>
                <button
                  type="button"
                  class="btn-secondary"
                  style={{ height: 48, marginTop: 12 }}
                  onClick={() => trocarModo("pin")}
                >
                  Ir para o PIN
                </button>
              </div>
            )}
            <button
              type="button"
              class="btn-primary"
              style={{ marginTop: 20 }}
              disabled={enviando}
              onClick={entrarConta}
            >
              {enviando ? "Aguarde..." : cadastro ? "Criar conta e entrar" : "Entrar com a conta"}
            </button>
            <button
              type="button"
              class="link-btn"
              style={{ marginTop: 16 }}
              onClick={() => { setCadastro(!cadastro); setErroConta(""); setMostrarRecuperacao(false); }}
            >
              {cadastro ? "Já tenho conta" : "Criar conta da empresa"}
            </button>
          </div>
        )}

        {modo === "pin" && (
          <div role="tabpanel">
            {erroPin && <p class="error-box" role="alert">{erroPin}</p>}
            <label class="label" for="pin">{criarPin ? "Crie o PIN de acesso" : "PIN de acesso"}</label>
            <input
              id="pin"
              class="field pin-field"
              type="password"
              inputMode="numeric"
              autocomplete="one-time-code"
              maxLength={8}
              value={pin}
              onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 8))}
              placeholder="••••"
              onKeyDown={(e) => { if (e.key === "Enter" && !criarPin) entrarPin(); }}
            />
            {criarPin && (
              <>
                <label class="label" for="pin2" style={{ marginTop: 16 }}>Repita o PIN</label>
                <input
                  id="pin2"
                  class="field pin-field"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={pin2}
                  onInput={(e) => setPin2((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 8))}
                  placeholder="••••"
                />
              </>
            )}
            <button
              type="button"
              class="btn-primary"
              style={{ marginTop: 20 }}
              disabled={enviando || pin.length < 4}
              onClick={entrarPin}
            >
              {enviando ? "Aguarde..." : criarPin ? "Criar PIN e entrar" : "Entrar com o PIN"}
            </button>
          </div>
        )}

        <p class="login-footer">
          <a href="/">Voltar para a página pública</a>
        </p>
      </div>
    </div>
  );
}
