/** Landing pública: identidade do negócio, hero real, horários e serviços. */
import { useEffect, useState } from "preact/hooks";
import { api, type TipoServico, type Prestador } from "../api";
import { formatBRL } from "../../shared/format";
import { DIAS_CURTOS } from "../components/status";
import { ErrorRetry, Skeleton, EmptyState } from "../components/ui";
import { MarcaRodape } from "./marca";

type Horarios = Record<string, { aberto: boolean; inicio: string; fim: string }>;

export function Landing() {
  const [nome, setNome] = useState("");
  const [endereco, setEndereco] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [horarios, setHorarios] = useState<Horarios>({});
  const [tipos, setTipos] = useState<TipoServico[]>([]);
  const [prestadores, setPrestadores] = useState<Prestador[]>([]);
  const [taxa, setTaxa] = useState(80);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [marca, setMarca] = useState<{ visivel: boolean; texto?: string }>({ visivel: false });

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const loja = await api<{
        nome: string; taxa_visita?: number; endereco?: string;
        whatsapp?: string; horarios?: Horarios; marca_facin?: boolean; marca_atribuicao?: string;
      }>("GET", "/api/public/loja");
      setNome(loja.nome || "Encanador");
      setMarca({ visivel: loja.marca_facin !== false, texto: loja.marca_atribuicao });
      setEndereco((loja.endereco || "").trim());
      setWhatsapp((loja.whatsapp || "").trim());
      setHorarios(loja.horarios || {});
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
  const diasAbertos = DIAS_CURTOS.map((dia, i) => {
    const h = horarios[String(i)];
    if (!h?.aberto) return null;
    return `${dia} ${h.inicio}–${h.fim}`;
  }).filter(Boolean) as string[];

  return (
    <div class="landing">
      <section class="landing-hero" aria-label={nome || "Empresa"}>
        <img
          class="landing-hero-img"
          src="/img/hero-servico.jpg"
          alt="Ferramentas e serviço hidráulico em visita técnica"
          width={1200}
          height={800}
        />
        <div class="landing-hero-shade" />
        <div class="landing-hero-copy">
          {marca.visivel && <p class="brand-mark brand-on-dark">facin</p>}
          <h1 class="landing-name">{carregando && !nome ? "…" : (nome || "Encanador")}</h1>
          <p class="landing-tag">
            Peça hidráulica ou elétrica. Descreva o problema, receba o orçamento e agende a visita.
          </p>
          <a href="/solicitar" class="btn-primary landing-cta">
            Pedir um serviço
          </a>
        </div>
      </section>

      <div class="landing-body">
        {(endereco || diasAbertos.length > 0 || whatsapp) && (
          <section class="landing-facts" aria-label="Dados da empresa">
            {endereco && (
              <div>
                <p class="fact-label">Endereço</p>
                <p class="fact-value">{endereco}</p>
              </div>
            )}
            {diasAbertos.length > 0 && (
              <div>
                <p class="fact-label">Horários</p>
                <p class="fact-value">{diasAbertos.join(" · ")}</p>
              </div>
            )}
            {whatsapp && (
              <div>
                <p class="fact-label">WhatsApp</p>
                <p class="fact-value font-mono">{whatsapp}</p>
              </div>
            )}
          </section>
        )}

        {erro && <ErrorRetry erro={erro} onRetry={carregar} />}
        {carregando && tipos.length === 0 && !erro && <Skeleton rows={4} />}

        <h2 class="section-h">Hidráulica</h2>
        {!carregando && hidraulica.length === 0 && !erro && (
          <EmptyState title="Sem serviços de hidráulica" body="Quando o dono cadastrar tipos nesta área, eles aparecem aqui." />
        )}
        {hidraulica.map((t) => (
          <div key={t.id} class="service-row">
            <p style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>{t.nome}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>{t.descricao}</p>
            {t.pede_visita_tecnica === 1 && (
              <p style={{ margin: "6px 0 0", color: "#78440A", fontSize: 13 }}>Costuma pedir visita técnica</p>
            )}
          </div>
        ))}

        <h2 class="section-h">Elétrica</h2>
        {!carregando && eletrica.length === 0 && !erro && (
          <EmptyState title="Sem serviços de elétrica" body="Quando o dono cadastrar tipos nesta área, eles aparecem aqui." />
        )}
        {eletrica.map((t) => (
          <div key={t.id} class="service-row">
            <p style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>{t.nome}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>{t.descricao}</p>
            {t.pede_visita_tecnica === 1 && (
              <p style={{ margin: "6px 0 0", color: "#78440A", fontSize: 13 }}>Costuma pedir visita técnica</p>
            )}
          </div>
        ))}

        <h2 class="section-h">Equipe</h2>
        {!carregando && prestadores.length === 0 && !erro && (
          <EmptyState title="Equipe em atualização" body="Os prestadores cadastrados aparecem nesta lista." />
        )}
        {prestadores.map((p) => (
          <div key={p.id} class="service-row">
            <p style={{ margin: 0, fontWeight: 600 }}>{p.name}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>
              {p.area === "ambas" ? "Hidráulica e elétrica" : p.area === "eletrica" ? "Elétrica" : "Hidráulica"}
            </p>
          </div>
        ))}

        <div class="visit-note">
          <p style={{ margin: 0, fontWeight: 600 }}>Visita técnica</p>
          <p class="muted" style={{ margin: "6px 0 0", fontSize: 15 }}>
            Taxa de {formatBRL(taxa ?? 0)} na visita.
            Esse valor é abatido do serviço quando você aprova o orçamento.
          </p>
        </div>

        <footer class="landing-footer">
          <p style={{ margin: 0 }}>Pedidos, orçamentos e agenda para encanadores e eletricistas.</p>
          <p style={{ margin: "8px 0 0" }}>
            <a href="/privacidade">Política de Privacidade</a>
            {" · "}
            <a href="/painel">Painel do dono</a>
          </p>
          <MarcaRodape visivel={marca.visivel} texto={marca.texto} />
        </footer>
      </div>
    </div>
  );
}
