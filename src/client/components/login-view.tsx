/** Login do dono por PIN — primeira entrada cria o PIN uma única vez. */
import { useEffect, useState } from "preact/hooks";
import { api, setToken } from "../api";

export function LoginView({ onLogin }: { onLogin: () => void }) {
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api<{ hasPin: boolean; accessConfigured: boolean }>("GET", "/api/owner/status")
      .then((s) => {
        if (!s.hasPin && !s.accessConfigured) {
          onLogin();
          return;
        }
        setHasPin(s.hasPin);
      })
      .catch(() => setHasPin(false));
  }, []);

  async function setup() {
    setErro("");
    if (pin.length < 4) { setErro("O PIN precisa de pelo menos 4 dígitos."); return; }
    if (pin !== pin2) { setErro("Os PINs não conferem."); return; }
    setEnviando(true);
    try {
      await api("POST", "/api/owner/setup", { pin });
      const login = await api<{ token: string; tenant: string }>("POST", "/api/owner/login", { pin });
      setToken(login.token, login.tenant);
      onLogin();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function login() {
    setErro("");
    setEnviando(true);
    try {
      const res = await api<{ token: string; tenant: string }>("POST", "/api/owner/login", { pin });
      setToken(res.token, res.tenant);
      onLogin();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (hasPin === null) {
    return <p style={{ padding: 20, color: "#57534C" }}>Carregando...</p>;
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <p style={{ margin: 0, fontWeight: 700, fontSize: 28, color: "#12663D" }}>facin</p>
      <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>
        {hasPin ? "Entrar no painel" : "Criar seu PIN"}
      </h1>
      <p style={{ color: "#4A4640", margin: "0 0 20px" }}>
        {hasPin
          ? "Digite o PIN para ver o dia organizado."
          : "Na primeira entrada, escolha um PIN. Só o hash fica guardado."}
      </p>
      {erro && (
        <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
          {erro}
        </p>
      )}
      <label class="label" for="pin">PIN</label>
      <input
        id="pin"
        class="field"
        type="password"
        inputMode="numeric"
        value={pin}
        onInput={(e) => setPin((e.target as HTMLInputElement).value)}
        placeholder="••••"
      />
      {!hasPin && (
        <>
          <label class="label" for="pin2" style={{ marginTop: 16 }}>Repita o PIN</label>
          <input
            id="pin2"
            class="field"
            type="password"
            inputMode="numeric"
            value={pin2}
            onInput={(e) => setPin2((e.target as HTMLInputElement).value)}
            placeholder="••••"
          />
        </>
      )}
      <button
        class="btn-primary"
        style={{ marginTop: 20 }}
        disabled={enviando}
        onClick={hasPin ? login : setup}
      >
        {enviando ? "Aguarde..." : hasPin ? "Entrar" : "Criar PIN"}
      </button>
    </div>
  );
}
