/** Página pública /p/<slug>: um link por empresa. */
import { useEffect, useState } from "preact/hooks";
import { api, type TipoServico } from "../api";
import { formatBRL } from "../../shared/format";
import { MarcaRodape, MarcaTopo } from "./marca";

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
  const [carregando, setCarregando] = useState(true);
  const [marca, setMarca] = useState<{ visivel: boolean; texto?: string }>({ visivel: false });

  async function carregar() {
    setErro("");
    setCarregando(true);
    const q = `?tenant=${encodeURIComponent(slug)}`;
    try {
      const loja = await api<{ nome: string; taxa_visita?: number; tenant?: string; marca_facin?: boolean; marca_atribuicao?: string }>("GET", `/api/public/loja${q}`);
      setNome(loja.nome || slug);
      setMarca({ visivel: loja.marca_facin !== false, texto: loja.marca_atribuicao });
      if (typeof loja.taxa_visita === "number") setTaxa(loja.taxa_visita);
      const t = await api<{ tipos: TipoServico[] }>("GET", `/api/public/tipos-servico${q}`);
      setTipos(t.tipos);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar esta empresa.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, [slug]);

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <MarcaTopo visivel={marca.visivel} size={28} />
      <h1 style={{ fontSize: 32, margin: "12px 0 8px", letterSpacing: "-0.02em" }}>
        {nome || (carregando ? "Carregando..." : slug)}
      </h1>
      <p style={{ margin: 0, color: "#4A4640", fontSize: 17 }}>
        Peça hidráulica ou elétrica. Orçamento na mão antes do serviço.
      </p>

      {erro && (
        <div style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12, margin: "16px 0" }}>
          <p style={{ margin: 0 }}>{erro}</p>
          <button class="btn-secondary" style={{ height: 40, marginTop: 10 }} onClick={carregar}>
            Tentar de novo
          </button>
        </div>
      )}

      <a
        href={`/solicitar?tenant=${encodeURIComponent(slug)}`}
        class="btn-primary"
        style={{ textDecoration: "none", margin: "20px 0" }}
      >
        Pedir um serviço
      </a>

      <h2 style={{ fontSize: 19, margin: "24px 0 12px" }}>Serviços</h2>
      {carregando && tipos.length === 0 && !erro && (
        <p style={{ color: "#57534C" }}>Carregando serviços...</p>
      )}
      {!carregando && tipos.length === 0 && !erro && (
        <p style={{ color: "#57534C" }}>Nenhum serviço cadastrado nesta empresa.</p>
      )}
      {tipos.map((t) => (
        <div key={t.id} style={{ marginBottom: 14, paddingBottom: 10, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{t.nome}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{t.descricao}</p>
        </div>
      ))}

      <p style={{ marginTop: 24, color: "#57534C", fontSize: 14 }}>
        Taxa de visita: {formatBRL(taxa ?? 0)}, abatida do orçamento aprovado.
      </p>

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid #D4CEC2", color: "#57534C", fontSize: 14 }}>
        <a href="/privacidade" style={{ color: "#12663D" }}>Política de Privacidade</a>
        <MarcaRodape visivel={marca.visivel} texto={marca.texto} />
      </footer>
    </div>
  );
}
