/** Configurações: taxa de visita, validade do orçamento, expediente, sinal. */
import { useEffect, useState } from "preact/hooks";
import { api } from "../api";

interface Settings {
  nome: string;
  whatsapp: string;
  endereco: string;
  antecedencia_minima_min: number;
  intervalo_min: number;
  taxa_visita: number;
  validade_orcamento_dias: number;
  retorno_dias: number;
  sinal_tipo: string;
  sinal_valor: number;
  lembrete_janelas: number[];
  horarios: Record<string, { aberto: boolean; inicio: string; fim: string }>;
  dias_semana: string[];
}

export function SettingsView() {
  const [s, setS] = useState<Settings | null>(null);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [carregando, setCarregando] = useState(true);

  async function carregar() {
    setErro("");
    setCarregando(true);
    try {
      const data = await api<Settings>("GET", "/api/settings");
      setS(data);
    } catch (e) {
      setS(null);
      setErro((e as Error).message || "Não foi possível carregar as configurações.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function salvar() {
    if (!s) return;
    setErro("");
    setOk("");
    try {
      await api("PUT", "/api/settings", s);
      setOk("Configurações salvas.");
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (carregando && !s) {
    return <p style={{ color: "#57534C" }}>Carregando...</p>;
  }

  if (!s) {
    return (
      <div>
        <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Configurações</h1>
        <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
          {erro || "Não foi possível carregar as configurações."}
        </p>
        <button class="btn-primary" style={{ marginTop: 16 }} onClick={carregar}>
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div>
      <h1 style={{ fontSize: 24, margin: "8px 0 16px" }}>Configurações</h1>
      {erro && <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>{erro}</p>}
      {ok && <p style={{ color: "#0D4F2F", background: "#E3F1EA", borderRadius: 12, padding: 12 }}>{ok}</p>}

      <label class="label" for="nome">Nome da empresa</label>
      <input id="nome" class="field" value={s.nome} onInput={(e) => setS({ ...s, nome: (e.target as HTMLInputElement).value })} placeholder="Nome que aparece na página pública" />

      <label class="label" for="whatsapp" style={{ marginTop: 16 }}>WhatsApp</label>
      <input id="whatsapp" class="field" value={s.whatsapp} onInput={(e) => setS({ ...s, whatsapp: (e.target as HTMLInputElement).value })} placeholder="Somente se você já tiver" />

      <label class="label" for="taxa" style={{ marginTop: 16 }}>Taxa de visita (R$)</label>
      <input
        id="taxa"
        class="field font-mono"
        type="number"
        value={s.taxa_visita}
        onInput={(e) => setS({ ...s, taxa_visita: Number((e.target as HTMLInputElement).value) })}
      />

      <label class="label" for="validade" style={{ marginTop: 16 }}>Validade do orçamento (dias)</label>
      <input
        id="validade"
        class="field font-mono"
        type="number"
        value={s.validade_orcamento_dias}
        onInput={(e) => setS({ ...s, validade_orcamento_dias: Number((e.target as HTMLInputElement).value) })}
      />

      <label class="label" for="sinal_tipo" style={{ marginTop: 16 }}>Sinal na aprovação</label>
      <select
        id="sinal_tipo"
        class="field"
        value={s.sinal_tipo}
        onChange={(e) => setS({ ...s, sinal_tipo: (e.target as HTMLSelectElement).value })}
      >
        <option value="nenhum">Nenhum</option>
        <option value="fixo">Valor fixo</option>
        <option value="percentual">Percentual</option>
      </select>

      {s.sinal_tipo !== "nenhum" && (
        <>
          <label class="label" for="sinal_valor" style={{ marginTop: 16 }}>
            {s.sinal_tipo === "percentual" ? "Percentual (%)" : "Valor do sinal (R$)"}
          </label>
          <input
            id="sinal_valor"
            class="field font-mono"
            type="number"
            value={s.sinal_valor}
            onInput={(e) => setS({ ...s, sinal_valor: Number((e.target as HTMLInputElement).value) })}
          />
        </>
      )}

      <label class="label" for="retorno" style={{ marginTop: 16 }}>Dias para "Hora de voltar"</label>
      <input
        id="retorno"
        class="field font-mono"
        type="number"
        value={s.retorno_dias}
        onInput={(e) => setS({ ...s, retorno_dias: Number((e.target as HTMLInputElement).value) })}
      />

      <h2 style={{ fontSize: 19, margin: "28px 0 12px" }}>Expediente</h2>
      {(s.dias_semana ?? []).map((dia, i) => {
        const h = s.horarios[String(i)] ?? { aberto: false, inicio: "07:00", fim: "18:00" };
        return (
          <div key={i} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500 }}>
              <input
                type="checkbox"
                checked={h.aberto}
                onChange={(e) => {
                  const aberto = (e.target as HTMLInputElement).checked;
                  setS({
                    ...s,
                    horarios: { ...s.horarios, [String(i)]: { ...h, aberto } },
                  });
                }}
              />
              {dia}
            </label>
            {h.aberto && (
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input
                  class="field font-mono"
                  value={h.inicio}
                  onInput={(e) => setS({
                    ...s,
                    horarios: { ...s.horarios, [String(i)]: { ...h, inicio: (e.target as HTMLInputElement).value } },
                  })}
                />
                <input
                  class="field font-mono"
                  value={h.fim}
                  onInput={(e) => setS({
                    ...s,
                    horarios: { ...s.horarios, [String(i)]: { ...h, fim: (e.target as HTMLInputElement).value } },
                  })}
                />
              </div>
            )}
          </div>
        );
      })}

      <button class="btn-primary" style={{ marginTop: 20 }} onClick={salvar}>Salvar</button>
    </div>
  );
}
