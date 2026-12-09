/** Página pública /p/<slug> — um link por empresa. */
import { useEffect, useState } from "preact/hooks";
import { api, type TipoServico } from "../api";

function slugFromPath(): string {
  const parts = window.location.pathname.split("/").filter(Boolean);
  return parts[1] || "default";
}

export function Vitrine() {
  const slug = slugFromPath();
  const [nome, setNome] = useState("");
  const [tipos, setTipos] = useState<TipoServico[]>([]);
  const [taxa, setTaxa] = useState(80);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const q = `?tenant=${encodeURIComponent(slug)}`;
    api<{ nome: string; taxa_visita?: number }>("GET", `/api/public/loja${q}`)
      .then((d) => {
        setNome(d.nome || slug);
        if (typeof d.taxa_visita === "number") setTaxa(d.taxa_visita);
      })
      .catch((e) => setErro(e.message));
    api<{ tipos: TipoServico[] }>("GET", `/api/public/tipos-servico${q}`)
      .then((d) => setTipos(d.tipos))
      .catch(() => {});
  }, [slug]);

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <p style={{ margin: 0, fontWeight: 700, fontSize: 28, color: "#12663D" }}>facin</p>
      <h1 style={{ fontSize: 32, margin: "12px 0 8px", letterSpacing: "-0.02em" }}>{nome || "Carregando..."}</h1>
      <p style={{ margin: 0, color: "#4A4640", fontSize: 17 }}>
        Peça hidráulica ou elétrica. Orçamento na mão antes do serviço.
      </p>

      {erro && <p style={{ color: "#8B1D1D" }}>{erro}</p>}

      <a
        href={`/solicitar?tenant=${encodeURIComponent(slug)}`}
        class="btn-primary"
        style={{ textDecoration: "none", margin: "20px 0" }}
      >
        Pedir um serviço
      </a>

      <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Serviços</h2>
      {tipos.map((t) => (
        <div key={t.id} style={{ marginBottom: 14, paddingBottom: 10, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{t.nome}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{t.descricao}</p>
        </div>
      ))}

      <p style={{ marginTop: 24, color: "#57534C", fontSize: 14 }}>
        Taxa de visita: {(taxa ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
        , abatida do orçamento aprovado.
      </p>

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid #D4CEC2", color: "#57534C", fontSize: 14 }}>
        <a href="/privacidade" style={{ color: "#12663D" }}>Política de Privacidade</a>
      </footer>
    </div>
  );
}
