/** Solicitação pública em 3 passos: tipo → endereço/problema → dados. */
import { useEffect, useState } from "preact/hooks";
import { api, tenantFromLocation, type TipoServico, type Solicitacao } from "../api";
import { formatPhoneBR, isValidPhoneBR, telefoneBR } from "../../shared/format";
import { MarcaRodape, MarcaTopo } from "./marca";

type Passo = 1 | 2 | 3 | "ok" | "minhas";

export function Solicitar() {
  const tenant = tenantFromLocation();
  const [passo, setPasso] = useState<Passo>(1);
  const [tipos, setTipos] = useState<TipoServico[]>([]);
  const [tipoId, setTipoId] = useState(0);
  const [endereco, setEndereco] = useState("");
  const [descricao, setDescricao] = useState("");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [identifier, setIdentifier] = useState("");
  const [shopName, setShopName] = useState("Encanador Piloto");
  const [minhas, setMinhas] = useState<Solicitacao[]>([]);
  const [consultaTel, setConsultaTel] = useState("");
  const [consultaNum, setConsultaNum] = useState("");
  const [marca, setMarca] = useState<{ visivel: boolean; texto?: string }>({ visivel: false });

  async function carregarCatalogo() {
    setErro("");
    setCarregando(true);
    try {
      const d = await api<{ tipos: TipoServico[] }>("GET", "/api/public/tipos-servico");
      setTipos(d.tipos);
      const loja = await api<{ nome: string; marca_facin?: boolean; marca_atribuicao?: string }>("GET", "/api/public/loja");
      setShopName(loja.nome || "Encanador Piloto");
      setMarca({ visivel: loja.marca_facin !== false, texto: loja.marca_atribuicao });
    } catch (e) {
      setErro((e as Error).message || "Não foi possível carregar os serviços.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregarCatalogo(); }, [tenant]);

  const tipoEscolhido = tipos.find((t) => t.id === tipoId);

  async function enviar() {
    setErro("");
    if (!isValidPhoneBR(telefoneBR(telefone))) {
      setErro("Informe o telefone com DDD.");
      return;
    }
    setEnviando(true);
    try {
      const res = await api<{ identifier: string }>("POST", "/api/public/solicitacoes", {
        nome,
        telefone: telefoneBR(telefone),
        email,
        tipo_servico_id: tipoId,
        endereco,
        descricao_problema: descricao,
      });
      setIdentifier(res.identifier);
      setConsultaTel(telefone);
      setConsultaNum(res.identifier);
      setPasso("ok");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  // Acompanhar pede o código do pedido E o telefone: só o telefone não
  // mostra nem cancela pedido de ninguém.
  async function carregarMinhas(numero = consultaNum) {
    setErro("");
    const num = numero.trim().toUpperCase();
    // Formato novo: SOL-12-K7Q2MX. O antigo (SOL-12) vai ao servidor, que
    // explica que só a empresa consulta esse.
    if (!/^[A-Z]+-\d+(-[0-9A-Z]{6})?$/.test(num)) {
      setErro("Informe o código do pedido como aparece na confirmação (ex.: SOL-12-K7Q2MX).");
      return;
    }
    if (!isValidPhoneBR(telefoneBR(consultaTel))) {
      setErro("Informe o telefone com DDD.");
      return;
    }
    setEnviando(true);
    try {
      const r = await api<{ solicitacao: Solicitacao }>(
        "GET",
        `/api/public/solicitacoes/${encodeURIComponent(num)}?telefone=${encodeURIComponent(telefoneBR(consultaTel))}`,
      );
      setMinhas([r.solicitacao]);
      setPasso("minhas");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  async function cancelarPedido(id: string) {
    setErro("");
    setEnviando(true);
    try {
      await api("POST", `/api/public/solicitacoes/${encodeURIComponent(id)}/cancelar`, {
        telefone: telefoneBR(consultaTel),
      });
      await carregarMinhas(id);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (passo === "ok") {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
        <MarcaTopo visivel={marca.visivel} />
        <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>Pedido recebido</h1>
        <p style={{ color: "#4A4640" }}>
          Sua solicitação <span class="font-mono" style={{ fontWeight: 600 }}>{identifier}</span> entrou na fila da {shopName}.
          Em breve você recebe o orçamento pelo WhatsApp.
        </p>
        <p style={{ color: "#4A4640", fontSize: 14 }}>
          Guarde o código do pedido (com as letras do final): para acompanhar ou cancelar, ele é pedido junto com o telefone.
        </p>
        <button class="btn-primary" style={{ marginTop: 24 }} onClick={() => carregarMinhas(identifier)}>
          Ver ou cancelar este pedido
        </button>
        <a
          href={tenant ? `/solicitar?tenant=${encodeURIComponent(tenant)}` : "/solicitar"}
          class="btn-secondary"
          style={{ textDecoration: "none", marginTop: 12 }}
        >
          Novo pedido
        </a>
        <a
          href={tenant ? `/p/${encodeURIComponent(tenant)}` : "/"}
          class="btn-secondary"
          style={{ textDecoration: "none", marginTop: 12 }}
        >
          Voltar
        </a>
        <MarcaRodape visivel={marca.visivel} texto={marca.texto} />
      </div>
    );
  }

  if (passo === "minhas") {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
        <MarcaTopo visivel={marca.visivel} />
        <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>Meu pedido</h1>
        <p style={{ color: "#57534C", margin: "0 0 16px" }}>{shopName}</p>
        {erro && (
          <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
            {erro}
          </p>
        )}
        {minhas.length === 0 && <p style={{ color: "#57534C" }}>Pedido não encontrado.</p>}
        {minhas.map((s) => (
          <div key={s.id} style={{ marginBottom: 14, paddingBottom: 12, borderBottom: "1px solid #D4CEC2" }}>
            <p style={{ margin: 0, fontWeight: 600 }} class="font-mono">{s.identifier}</p>
            <p style={{ margin: "4px 0 0", color: "#4A4640", fontSize: 14 }}>
              {s.tipo_servico_nome} · {s.status}
            </p>
            {!["concluida", "cancelada", "recusada"].includes(s.status) && (
              <button
                class="btn-secondary"
                style={{ height: 40, marginTop: 10 }}
                disabled={enviando}
                onClick={() => cancelarPedido(s.identifier)}
              >
                Cancelar pedido
              </button>
            )}
          </div>
        ))}
        <button class="btn-secondary" style={{ marginTop: 16 }} onClick={() => setPasso(1)}>
          Voltar ao pedido
        </button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <header style={{ padding: "12px 0" }}>
        <MarcaTopo visivel={marca.visivel} />
        <h1 style={{ fontSize: 24, margin: "12px 0 4px" }}>Pedir serviço</h1>
        <p style={{ margin: 0, color: "#57534C", fontSize: 14 }}>
          {shopName} · Passo {passo} de 3
        </p>
      </header>

      {erro && (
        <div style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <p style={{ margin: 0 }}>{erro}</p>
          {carregando === false && tipos.length === 0 && (
            <button class="btn-secondary" style={{ height: 40, marginTop: 10 }} onClick={carregarCatalogo}>
              Tentar de novo
            </button>
          )}
        </div>
      )}

      {carregando && tipos.length === 0 && !erro && (
        <p style={{ color: "#57534C" }}>Carregando serviços...</p>
      )}

      {passo === 1 && !carregando && (
        <div>
          <h2 style={{ fontSize: 19, margin: "16px 0 12px" }}>O que você precisa</h2>
          {tipos.length === 0 && !erro && (
            <p style={{ color: "#57534C" }}>Nenhum serviço disponível nesta empresa.</p>
          )}
          {tipos.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTipoId(t.id)}
              style={{
                display: "block", width: "100%", textAlign: "left", marginBottom: 10,
                padding: 16, borderRadius: 12,
                border: tipoId === t.id ? "2px solid #12663D" : "1px solid #B5AEA0",
                background: tipoId === t.id ? "#E3F1EA" : "#FAF8F4",
                cursor: "pointer", fontFamily: "inherit",
              }}
            >
              <p style={{ margin: 0, fontWeight: 600 }}>{t.nome}</p>
              <p style={{ margin: "4px 0 0", color: "#57534C", fontSize: 13 }}>
                {t.area === "eletrica" ? "Elétrica" : "Hidráulica"}
                {t.pede_visita_tecnica === 1 ? " · visita técnica" : ""}
              </p>
            </button>
          ))}
          <button
            class="btn-primary"
            style={{ marginTop: 16 }}
            disabled={!tipoId}
            onClick={() => { setErro(""); setPasso(2); }}
          >
            Continuar
          </button>
          <div style={{ marginTop: 24, paddingTop: 16, borderTop: "1px solid #D4CEC2" }}>
            <p style={{ margin: "0 0 8px", color: "#57534C", fontSize: 14 }}>Já pediu serviço?</p>
            <label class="label" for="consultaNum">Código do pedido</label>
            <input
              id="consultaNum"
              class="field"
              value={consultaNum}
              onInput={(e) => setConsultaNum((e.target as HTMLInputElement).value)}
              placeholder="SOL-12-K7Q2MX"
              autoCapitalize="characters"
            />
            <label class="label" for="consultaTel" style={{ marginTop: 12 }}>Telefone com DDD</label>
            <input
              id="consultaTel"
              class="field"
              value={consultaTel}
              onInput={(e) => setConsultaTel(formatPhoneBR((e.target as HTMLInputElement).value))}
              placeholder="(81) 99999-0000"
              inputMode="tel"
            />
            <button class="btn-secondary" style={{ marginTop: 12 }} disabled={enviando} onClick={() => carregarMinhas()}>
              Ver meu pedido
            </button>
          </div>
        </div>
      )}

      {passo === 2 && (
        <div>
          <h2 style={{ fontSize: 19, margin: "16px 0 12px" }}>Onde e o que aconteceu</h2>
          {tipoEscolhido && (
            <p style={{ color: "#4A4640", fontSize: 14, marginBottom: 16 }}>
              {tipoEscolhido.nome}
            </p>
          )}
          <label class="label" for="endereco">Endereço</label>
          <input
            id="endereco"
            class="field"
            value={endereco}
            onInput={(e) => setEndereco((e.target as HTMLInputElement).value)}
            placeholder="Rua, número, bairro"
          />
          <label class="label" for="descricao" style={{ marginTop: 16 }}>Descreva o problema</label>
          <textarea
            id="descricao"
            value={descricao}
            onInput={(e) => setDescricao((e.target as HTMLTextAreaElement).value)}
            placeholder="Ex.: torneira da cozinha pingando sem parar"
            style={{
              width: "100%", minHeight: 120, borderRadius: 12, background: "#FAF8F4",
              border: "1px solid #B5AEA0", padding: 16, fontSize: 16, fontFamily: "inherit",
              color: "#181715", resize: "vertical",
            }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button class="btn-secondary" onClick={() => setPasso(1)}>Voltar</button>
            <button
              class="btn-primary"
              disabled={endereco.trim().length < 5 || descricao.trim().length < 5}
              onClick={() => { setErro(""); setPasso(3); }}
            >
              Continuar
            </button>
          </div>
        </div>
      )}

      {passo === 3 && (
        <div>
          <h2 style={{ fontSize: 19, margin: "16px 0 12px" }}>Seus dados</h2>
          <label class="label" for="nome">Nome</label>
          <input
            id="nome"
            class="field"
            value={nome}
            onInput={(e) => setNome((e.target as HTMLInputElement).value)}
            placeholder="Nome completo"
          />
          <label class="label" for="telefone" style={{ marginTop: 16 }}>Telefone com DDD</label>
          <input
            id="telefone"
            class="field"
            value={telefone}
            onInput={(e) => setTelefone(formatPhoneBR((e.target as HTMLInputElement).value))}
            placeholder="(81) 99999-0000"
            inputMode="tel"
          />
          <label class="label" for="email" style={{ marginTop: 16 }}>E-mail (opcional)</label>
          <input
            id="email"
            class="field"
            value={email}
            onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
            placeholder="seu@email.com"
            inputMode="email"
          />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button class="btn-secondary" onClick={() => setPasso(2)}>Voltar</button>
            <button
              class="btn-primary"
              disabled={enviando || nome.trim().length < 2 || !isValidPhoneBR(telefoneBR(telefone))}
              onClick={enviar}
            >
              {enviando ? "Enviando..." : "Enviar pedido"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Alias mantido para compatibilidade com import antigo. */
export { Solicitar as Agendar };
