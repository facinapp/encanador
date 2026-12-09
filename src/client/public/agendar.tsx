/** Solicitação pública em 3 passos: tipo → endereço/problema → dados. */
import { useEffect, useState } from "preact/hooks";
import { api, type TipoServico } from "../api";
import { formatPhoneBR, isValidPhoneBR, digitsOnly } from "../../shared/format";

type Passo = 1 | 2 | 3 | "ok";

export function Solicitar() {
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
  const [identifier, setIdentifier] = useState("");
  const [shopName, setShopName] = useState("Encanador Piloto");

  useEffect(() => {
    api<{ tipos: TipoServico[] }>("GET", "/api/public/tipos-servico")
      .then((d) => setTipos(d.tipos))
      .catch((e) => setErro(e.message));
    api<{ nome: string }>("GET", "/api/public/loja")
      .then((d) => setShopName(d.nome || "Encanador Piloto"))
      .catch(() => {});
  }, []);

  const tipoEscolhido = tipos.find((t) => t.id === tipoId);

  async function enviar() {
    setErro("");
    if (!isValidPhoneBR(digitsOnly(telefone))) {
      setErro("Informe o telefone com DDD.");
      return;
    }
    setEnviando(true);
    try {
      const res = await api<{ identifier: string }>("POST", "/api/public/solicitacoes", {
        nome,
        telefone: digitsOnly(telefone),
        email,
        tipo_servico_id: tipoId,
        endereco,
        descricao_problema: descricao,
      });
      setIdentifier(res.identifier);
      setPasso("ok");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  if (passo === "ok") {
    return (
      <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 24, color: "#12663D" }}>facin</p>
        <h1 style={{ fontSize: 24, margin: "16px 0 8px" }}>Pedido recebido</h1>
        <p style={{ color: "#4A4640" }}>
          Sua solicitação <span class="font-mono" style={{ fontWeight: 600 }}>{identifier}</span> entrou na fila da {shopName}.
          Em breve você recebe o orçamento pelo WhatsApp.
        </p>
        <a href="/" class="btn-secondary" style={{ textDecoration: "none", marginTop: 24 }}>
          Voltar
        </a>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: 20, minHeight: "100dvh" }}>
      <header style={{ padding: "12px 0" }}>
        <p style={{ margin: 0, fontWeight: 700, fontSize: 24, color: "#12663D" }}>facin</p>
        <h1 style={{ fontSize: 24, margin: "12px 0 4px" }}>Pedir serviço</h1>
        <p style={{ margin: 0, color: "#57534C", fontSize: 14 }}>Passo {passo} de 3</p>
      </header>

      {erro && (
        <p style={{ color: "#8B1D1D", background: "#FBE6E4", border: "1px solid #C8524B", borderRadius: 12, padding: 12 }}>
          {erro}
        </p>
      )}

      {passo === 1 && (
        <div>
          <h2 style={{ fontSize: 19, margin: "16px 0 12px" }}>O que você precisa</h2>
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
              disabled={enviando || nome.trim().length < 2 || !isValidPhoneBR(digitsOnly(telefone))}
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
