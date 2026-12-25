/** Ajustes: taxa de visita, validade do orçamento, expediente, sinal, Pix e PIN do painel. */
import { useEffect, useState } from "preact/hooks";
import { api, setToken } from "../api";
import { ErrorRetry, Skeleton, ScreenTitle, OkBanner } from "./ui";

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
  pix_chave: string;
  pix_nome: string;
  pix_cidade: string;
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
    return (
      <div class="screen">
        <ScreenTitle title="Ajustes" />
        <Skeleton rows={5} />
      </div>
    );
  }

  if (!s) {
    return (
      <div class="screen">
        <ScreenTitle title="Ajustes" />
        <ErrorRetry erro={erro || "Não foi possível carregar as configurações."} onRetry={carregar} />
      </div>
    );
  }

  return (
    <div class="screen">
      <ScreenTitle title="Ajustes" subtitle="Empresa, expediente, taxa e sinal." />
      {erro && <ErrorRetry erro={erro} />}
      {ok && <OkBanner>{ok}</OkBanner>}

      <label class="label" for="nome">Nome da empresa</label>
      <input id="nome" class="field" value={s.nome} onInput={(e) => setS({ ...s, nome: (e.target as HTMLInputElement).value })} placeholder="Nome que aparece na página pública" />

      <label class="label" for="whatsapp" style={{ marginTop: 16 }}>WhatsApp</label>
      <input id="whatsapp" class="field" value={s.whatsapp} onInput={(e) => setS({ ...s, whatsapp: (e.target as HTMLInputElement).value })} placeholder="Somente se você já tiver" />

      <label class="label" for="endereco" style={{ marginTop: 16 }}>Endereço</label>
      <input id="endereco" class="field" value={s.endereco} onInput={(e) => setS({ ...s, endereco: (e.target as HTMLInputElement).value })} placeholder="Rua, número, bairro" />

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

      <h2 class="section-h">Pix da empresa</h2>
      <p class="muted-sm" style={{ margin: "0 0 8px" }}>O sinal cai nesta chave. Sem chave, o sinal não gera Pix.</p>
      <label class="label" for="pix_chave">Chave Pix (CPF/CNPJ só números, celular com +55, e-mail ou chave aleatória)</label>
      <input
        id="pix_chave" class="field" autoComplete="off" maxLength={77}
        value={s.pix_chave ?? ""}
        onInput={(e) => setS({ ...s, pix_chave: (e.target as HTMLInputElement).value })}
      />
      <label class="label" for="pix_nome" style={{ marginTop: 16 }}>Nome de quem recebe</label>
      <input
        id="pix_nome" class="field" maxLength={25}
        value={s.pix_nome ?? ""}
        onInput={(e) => setS({ ...s, pix_nome: (e.target as HTMLInputElement).value })}
      />
      <label class="label" for="pix_cidade" style={{ marginTop: 16 }}>Cidade</label>
      <input
        id="pix_cidade" class="field" maxLength={15}
        value={s.pix_cidade ?? ""}
        onInput={(e) => setS({ ...s, pix_cidade: (e.target as HTMLInputElement).value })}
      />

      <label class="label" for="retorno" style={{ marginTop: 16 }}>Dias para "Hora de voltar"</label>
      <input
        id="retorno"
        class="field font-mono"
        type="number"
        value={s.retorno_dias}
        onInput={(e) => setS({ ...s, retorno_dias: Number((e.target as HTMLInputElement).value) })}
      />

      <h2 class="section-h">Expediente</h2>
      {(s.dias_semana ?? []).map((dia, i) => {
        const h = s.horarios[String(i)] ?? { aberto: false, inicio: "07:00", fim: "18:00" };
        return (
          <div key={i} class="service-row">
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 500, minHeight: 48 }}>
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
              <div class="btn-row" style={{ marginTop: 8 }}>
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

      <button type="button" class="btn-primary" style={{ marginTop: 20 }} onClick={salvar}>Salvar</button>

      <TrocarPin />
    </div>
  );
}

/**
 * Criar ou trocar o PIN do painel: pede o PIN atual ou a senha da conta (um
 * aparelho logado sozinho não troca). Depois da troca, os outros aparelhos
 * precisam entrar de novo; este recebe a sessão nova.
 */
function TrocarPin() {
  const [prova, setProva] = useState("");
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function trocar() {
    setErro("");
    setOk("");
    if (!/^\d{6,8}$/.test(novo)) { setErro("O PIN novo precisa ter de 6 a 8 dígitos."); return; }
    if (!prova) { setErro("Informe o PIN atual ou a senha da conta."); return; }
    setEnviando(true);
    try {
      // O servidor confere como PIN atual e, se não for, como senha da conta.
      const res = await api<{ token: string; tenant: string }>("POST", "/api/owner/pin", {
        pin_novo: novo, pin_atual: prova, senha: prova,
      });
      setToken(res.token, res.tenant);
      setProva("");
      setNovo("");
      setOk("PIN salvo. Nos outros aparelhos, entre de novo.");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <h2 class="section-h">PIN do painel</h2>
      {erro && <ErrorRetry erro={erro} />}
      {ok && <OkBanner>{ok}</OkBanner>}
      <label class="label" for="pin-prova">PIN atual ou senha da conta</label>
      <input id="pin-prova" class="field" type="password" autocomplete="current-password" value={prova}
        onInput={(e) => setProva((e.target as HTMLInputElement).value)} />
      <label class="label" for="pin-novo" style={{ marginTop: 16 }}>PIN novo (6 a 8 dígitos)</label>
      <input id="pin-novo" class="field pin-field" type="password" inputMode="numeric" maxLength={8} autocomplete="new-password" value={novo}
        onInput={(e) => setNovo((e.target as HTMLInputElement).value.replace(/\D/g, ""))} />
      <button type="button" class="btn-secondary" style={{ marginTop: 16 }} disabled={enviando} onClick={trocar}>
        {enviando ? "Aguarde..." : "Salvar PIN"}
      </button>
    </>
  );
}
