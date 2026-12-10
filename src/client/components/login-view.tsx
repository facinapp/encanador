/** Login do dono: aba Conta (e-mail/senha) ou aba PIN. Erros não cruzam de aba. */
import { useState } from "preact/hooks";
import { api, setToken } from "../api";

export function LoginView({ onLogin }: { onLogin: () => void }) {
  const [modo, setModo] = useState<"conta" | "pin">("conta");
  const [erroConta, setErroConta] = useState("");
  const [erroPin, setErroPin] = useState("");
  const [enviando, setEnviando] = useState(false);

  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [nomeEmpresa, setNomeEmpresa] = useState("");
  const [cadastro, setCadastro] = useState(false);

  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [criarPin, setCriarPin] = useState(false);

  function trocarModo(proximo: "conta" | "pin") {
    setModo(proximo);
    setErroConta("");
    setErroPin("");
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
      if (pin.length < 4) { setErroPin("O PIN precisa de pelo menos 4 dígitos."); return; }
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
        setErroPin("Crie o PIN de acesso do painel (4 a 8 dígitos). Só a primeira vez.");
      } else {
        setErroPin(msg);
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <p style={{ margin: "24px 0 4px", fontWeight: 700, fontSize: 28, color: "#12663D" }}>facin</p>
      <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Painel do dono</h1>
      <p style={{ color: "#4A4640", margin: "0 0 20px" }}>
        Entre com a conta da empresa ou com o PIN do painel.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <button
          type="button"
          class="btn-secondary"
          style={{
            background: modo === "conta" ? "#E3F1EA" : undefined,
            borderColor: modo === "conta" ? "#12663D" : undefined,
          }}
          onClick={() => trocarModo("conta")}
        >
          Conta
        </button>
        <button
          type="button"
          class="btn-secondary"
          style={{
            background: modo === "pin" ? "#E3F1EA" : undefined,
            borderColor: modo === "pin" ? "#12663D" : undefined,
          }}
          onClick={() => trocarModo("pin")}
        >
          PIN
        </button>
      </div>

      {modo === "conta" && (
        <div>
          {erroConta && (
            <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
              {erroConta}
            </p>
          )}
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
          <button
            class="btn-primary"
            style={{ marginTop: 20 }}
            disabled={enviando}
            onClick={entrarConta}
          >
            {enviando ? "Aguarde..." : cadastro ? "Criar conta e entrar" : "Entrar"}
          </button>
          <button
            type="button"
            style={{
              background: "none", border: "none", color: "#12663D", fontWeight: 600,
              marginTop: 16, cursor: "pointer", width: "100%", fontFamily: "inherit",
            }}
            onClick={() => { setCadastro(!cadastro); setErroConta(""); }}
          >
            {cadastro ? "Já tenho conta" : "Criar conta da empresa"}
          </button>
        </div>
      )}

      {modo === "pin" && (
        <div>
          {erroPin && (
            <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
              {erroPin}
            </p>
          )}
          <label class="label" for="pin">{criarPin ? "Crie o PIN de acesso" : "PIN de acesso"}</label>
          <input
            id="pin"
            class="field"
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
                class="field"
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
            class="btn-primary"
            style={{ marginTop: 20 }}
            disabled={enviando || pin.length < 4}
            onClick={entrarPin}
          >
            {enviando ? "Aguarde..." : criarPin ? "Criar PIN e entrar" : "Entrar"}
          </button>
        </div>
      )}

      <p style={{ marginTop: 24, textAlign: "center", color: "#57534C", fontSize: 14 }}>
        <a href="/" style={{ color: "#12663D" }}>Voltar para a página pública</a>
      </p>
    </div>
  );
}
