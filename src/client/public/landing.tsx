/** Landing do encanador: vitrine pública + entrada da solicitação. */
import { useEffect, useState } from "preact/hooks";
import { api, type TipoServico, type Prestador } from "../api";
import { formatBRL } from "../../shared/format";

export function Landing() {
  const [nome, setNome] = useState("Encanador Piloto");
  const [tipos, setTipos] = useState<TipoServico[]>([]);
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [taxa, setTaxa] = useState(80);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const loja = await api<{ nome: string; taxa_visita?: number }>("GET", "/api/public/loja");
      setNome(loja.nome || "Encanador Piloto");
      if (typeof loja.taxa_visita === "number") setTaxa(loja.taxa_visita);
      const t = await api<{ tipos: TipoServico[] }>("GET", "/api/public/tipos-servico");
      setTipos(t.tipos);
      const p = await api<{ prestadores: Prestador[] }>("GET", "/api/public/prestadores");
      setPrestadores(p.prestadores);
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar a página.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  const hidraulica = tipos.filter((t) => t.area === "hidraulica");
  const eletrica = tipos.filter((t) => t.area === "eletrica");

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "20px", minHeight: "100dvh" }}>
      <header style={{ padding: "24px 0 8px" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 28, color: "#12663D", letterSpacing: "-0.02em" }}>facin</p>
        <h1 style={{ margin: "12px 0 8px", fontSize: 32, lineHeight: 1.15, letterSpacing: "-0.02em" }}>{nome}</h1>
        <p style={{ margin: 0, color: "#4A4640", fontSize: 17 }}>
          Peça hidráulica ou elétrica. Descreva o problema, receba o orçamento e agende a visita.
        </p>
      </header>

      <a href="/solicitar" class="btn-primary" style={{ textDecoration: "none", margin: "20px 0" }}>
        Pedir um serviço
      </a>

      {erro && (
        <div style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <p style={{ margin: 0 }}>{erro}</p>
          <button class="btn-secondary" style={{ height: 40, marginTop: 10 }} onClick={carregar}>
            Tentar de novo
          </button>
        </div>
      )}

      {carregando && tipos.length === 0 && !erro && (
        <p style={{ color: "#57534C" }}>Carregando serviços...</p>
      )}

      <h2 style={{ fontSize: 19, margin: "28px 0 12px" }}>Hidráulica</h2>
      {hidraulica.map((t) => (
        <div key={t.id} style={{ marginBottom: 16, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>{t.nome}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{t.descricao}</p>
          {t.pede_visita_tecnica === 1 && (
            <p style={{ margin: "6px 0 0", color: "#78440A", fontSize: 13 }}>Costuma pedir visita técnica</p>
          )}
        </div>
      ))}

      <h2 style={{ fontSize: 19, margin: "28px 0 12px" }}>Elétrica</h2>
      {eletrica.map((t) => (
        <div key={t.id} style={{ marginBottom: 16, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>{t.nome}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>{t.descricao}</p>
          {t.pede_visita_tecnica === 1 && (
            <p style={{ margin: "6px 0 0", color: "#78440A", fontSize: 13 }}>Costuma pedir visita técnica</p>
          )}
        </div>
      ))}

      <h2 style={{ fontSize: 19, margin: "28px 0 12px" }}>Equipe</h2>
      {prestadores.map((p) => (
        <div key={p.id} style={{ marginBottom: 12 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
          <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 14 }}>
            {p.area === "ambas" ? "Hidráulica e elétrica" : p.area === "eletrica" ? "Elétrica" : "Hidráulica"}
          </p>
        </div>
      ))}

      <div style={{ marginTop: 28, padding: 16, background: "#E3F1EA", borderRadius: 12 }}>
        <p style={{ margin: 0, fontWeight: 600 }}>Visita técnica</p>
        <p style={{ margin: "6px 0 0", color: "#4A4640", fontSize: 15 }}>
          Taxa de {formatBRL(taxa ?? 0)} na visita.
          Esse valor é abatido do serviço quando você aprova o orçamento.
        </p>
      </div>

      <footer style={{ marginTop: 32, paddingTop: 16, borderTop: "1px solid #D4CEC2", color: "#57534C", fontSize: 14 }}>
        <p style={{ margin: 0 }}>encanador.facin.app. Pedidos, orçamentos e agenda para encanadores e eletricistas.</p>
        <p style={{ margin: "8px 0 0" }}>
          <a href="/privacidade" style={{ color: "#12663D" }}>Política de Privacidade</a>
          {" · "}
          <a href="/painel" style={{ color: "#12663D" }}>Painel do dono</a>
        </p>
      </footer>
    </div>
  );
}
