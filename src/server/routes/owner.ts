/**
 * Rotas do dono — painel, PIN, solicitações, orçamentos, visitas,
 * clientes, prestadores e caixa.
 *
 * O PIN (setup/login/status) é público por necessidade; o resto passa
 * pela guarda do index.ts e exige o token do dono do próprio tenant.
 * O login por PIN tem limite de tentativas por tenant e por IP, contado
 * antes de conferir e crescente a cada bloqueio.
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { requireOwner, requireOwnerStrict, setupOwnerPin, loginOwnerPin, ownerHasPin, criarPinDaConta, trocarPin, suporteAutorizado } from "../lib/auth.ts";
import {
  LIMITE_CONTA, LIMITE_IP, ipDoPedido, tentar,
  limparTentativas, mensagemBloqueio as mensagemBloqueioLogin,
} from "../core/limite.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";
import {
  getSolicitacao, listSolicitacoes, listSolicitacoesForCliente,
  caixaDoDia, resumoDoDia, canTransition, setStatus, statusLabel,
} from "../lib/solicitacoes.ts";
import { createSolicitacao } from "../lib/create-solicitacao.ts";
import {
  criarOrcamento, enviarOrcamento, responderOrcamento,
  listOrcamentos, listItens, getOrcamento, mensagemOrcamento,
} from "../lib/orcamentos.ts";
import { agendarVisita, listVisitasForDate, getVisita, cancelarVisita } from "../lib/visitas.ts";
import { carregarVisitaFila, gerarFilaParaVisita, cancelarFilaPendente, enfileirarOrcamento } from "../lib/lembretes.ts";
import { waMeLink } from "../../shared/mensagens.ts";
import { ensureSeeded } from "../seed.ts";
import { estadoPlano, podeCriarNovo, mensagemBloqueio } from "../lib/plano.ts";

export const ownerRoutes = new Hono();

ownerRoutes.get("/api/owner/plano", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  return c.json(await estadoPlano(tenantId(c)));
});

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

async function guard(c: Parameters<typeof requireOwner>[0]) {
  const owner = await requireOwner(c);
  if (!owner) return null;
  return owner;
}

/* ---------- PIN do dono ---------- */

// Sem token, o setup só cria o primeiro PIN do piloto (`default`) numa
// instalação nova, e só com o segredo do suporte (`x-facin-suporte`); sem
// ele, 404. Uma empresa cadastrada só cria o PIN já logada na conta.
ownerRoutes.post("/api/owner/setup", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { pin?: string } | null;
  const pin = String(body?.pin ?? "");
  const owner = await requireOwner(c as never);
  if (owner) {
    const result = await criarPinDaConta(owner.tenant, pin);
    if (!result.ok) return c.json({ error: result.error }, result.status ?? 400);
    return c.json({ ok: true });
  }
  if (!suporteAutorizado(c as never)) {
    return c.json({ error: "Empresa não encontrada. Para criar a sua, faça o cadastro com e-mail e senha." }, 404);
  }
  if (await ownerHasPin(c, tenant)) {
    return c.json({ error: "PIN já criado para esta empresa — entre com o PIN." }, 409);
  }
  const result = await setupOwnerPin(c, tenant, pin);
  if (!result.ok) {
    if (result.status === 409) return c.json({ error: "Entre com a conta da empresa para criar o PIN." }, 401);
    return c.json({ error: result.error }, result.status ?? 400);
  }
  return c.json({ ok: true });
});

ownerRoutes.post("/api/owner/login", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { pin?: string } | null;
  // Conta a tentativa ANTES de conferir o PIN: uma rajada em paralelo não
  // passa do limite. Cada bloqueio seguido dobra (core/limite.ts).
  const chavePin = `pin:${tenant}`;
  const espera = await tentar([[chavePin, LIMITE_CONTA], [`ip:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueioLogin(espera) }, 429);
  const result = await loginOwnerPin(c, tenant, String(body?.pin ?? ""));
  if (!result.ok) return c.json({ error: result.error }, 401);
  await limparTentativas(chavePin);
  return c.json({ ok: true, token: result.token, tenant });
});

// Trocar (ou criar) o PIN já logado: pede o PIN atual ou a senha da conta,
// com o mesmo limite do login (a conferência do PIN atual é um palpite).
ownerRoutes.post("/api/owner/pin", async (c) => {
  const owner = await requireOwner(c as never);
  if (!owner) return c.json({ error: "Login necessário." }, 401);
  const body = await c.req.json().catch(() => null) as { pin_novo?: string; pin_atual?: string; senha?: string } | null;
  const pinNovo = String(body?.pin_novo ?? "");
  if (!body?.pin_atual && !body?.senha) {
    return c.json({ error: "Confirme com o PIN atual ou a senha da conta." }, 400);
  }
  const chavePin = `pin:${owner.tenant}`;
  const espera = await tentar([[chavePin, LIMITE_CONTA], [`ip:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueioLogin(espera) }, 429);
  const result = await trocarPin(owner.tenant, pinNovo, { pinAtual: body?.pin_atual, senha: body?.senha });
  if (!result.ok) return c.json({ error: result.error }, result.status ?? 400);
  await limparTentativas(chavePin);
  return c.json({ ok: true, token: result.token, tenant: owner.tenant });
});

ownerRoutes.get("/api/owner/status", async (c) => {
  const tenant = tenantId(c);
  const hasPin = await ownerHasPin(c, tenant);
  return c.json({ tenant, hasPin });
});

ownerRoutes.get("/api/owner/me", async (c) => {
  const owner = await requireOwnerStrict(c);
  if (!owner) return c.json({ error: "Login necessário." }, 401);
  return c.json({ tenant: owner.tenant, iss: owner.iss ?? null });
});

/* ---------- Resumo e caixa ---------- */

ownerRoutes.get("/api/owner/resumo", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  await ensureSeeded();
  const tenant = tenantId(c);
  const data = c.req.query("data") ?? todayISO();
  const resumo = await resumoDoDia(tenant, data);
  const settings = await getSettings(tenant);
  return c.json({ ...resumo, shopName: nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined) });
});

ownerRoutes.get("/api/owner/caixa", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const data = c.req.query("data") ?? todayISO();
  const caixa = await caixaDoDia(tenant, data);
  return c.json(caixa);
});

/* ---------- Solicitações ---------- */

ownerRoutes.get("/api/owner/solicitacoes", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  await ensureSeeded();
  const tenant = tenantId(c);
  const status = c.req.query("status");
  const clienteId = Number(c.req.query("cliente_id") ?? 0);
  let rows;
  if (clienteId > 0) {
    rows = await listSolicitacoesForCliente(tenant, clienteId);
  } else {
    rows = await listSolicitacoes(tenant, status || undefined);
  }
  return c.json({ solicitacoes: rows });
});

ownerRoutes.get("/api/owner/solicitacoes/:id", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const solicitacao = await getSolicitacao(tenant, Number(c.req.param("id")));
  if (!solicitacao) return c.json({ error: "Solicitação não encontrada." }, 404);
  const orcamentos = await listOrcamentos(tenant, solicitacao.id);
  const visitas = await query(
    `SELECT v.*, p.name as prestador_name FROM visitas v
     LEFT JOIN prestadores p ON p.id = v.prestador_id AND p.tenant_id = v.tenant_id
     WHERE v.tenant_id = ? AND v.solicitacao_id = ? ORDER BY v.scheduled_date, v.start_time`,
    [tenant, solicitacao.id],
  );
  return c.json({ ...solicitacao, orcamentos, visitas, status_label: statusLabel(solicitacao.status) });
});

ownerRoutes.post("/api/owner/solicitacoes", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  await ensureSeeded();
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as {
    nome?: string; telefone?: string; email?: string;
    tipo_servico_id?: number; endereco?: string; descricao_problema?: string;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  const result = await createSolicitacao({
    tenant,
    nome: body.nome ?? "",
    telefone: body.telefone ?? "",
    email: body.email ?? "",
    tipoServicoId: Number(body.tipo_servico_id ?? 0),
    endereco: body.endereco ?? "",
    descricaoProblema: body.descricao_problema ?? "",
    origem: "painel",
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json({ ok: true, identifier: result.identifier, id: result.solicitacaoId }, 201);
});

ownerRoutes.patch("/api/owner/solicitacoes/:id/status", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const id = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => null) as { status?: string; forma_pagamento?: string } | null;
  const to = String(body?.status ?? "");
  const solicitacao = await getSolicitacao(tenant, id);
  if (!solicitacao) return c.json({ error: "Solicitação não encontrada." }, 404);
  if (!canTransition(solicitacao.status, to)) {
    return c.json({ error: `Não dá para mudar de ${solicitacao.status} para ${to}.` }, 400);
  }
  if (to === "concluida") {
    const forma = String(body?.forma_pagamento ?? "").trim();
    if (!forma) return c.json({ error: "Informe a forma de pagamento para concluir." }, 400);
    await setStatus(tenant, id, "concluida", { forma_pagamento: forma });
    // Cancela fila das visitas desta solicitação.
    const visitas = await query<{ id: number }>(
      "SELECT id FROM visitas WHERE tenant_id = ? AND solicitacao_id = ?", [tenant, id],
    );
    for (const v of visitas) await cancelarFilaPendente(tenant, v.id);
  } else {
    await setStatus(tenant, id, to);
  }
  const updated = await getSolicitacao(tenant, id);
  return c.json({ ok: true, solicitacao: updated });
});

ownerRoutes.post("/api/owner/solicitacoes/:id/sinal-confirmado", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const id = Number(c.req.param("id"));
  const solicitacao = await getSolicitacao(tenant, id);
  if (!solicitacao) return c.json({ error: "Solicitação não encontrada." }, 404);
  if (solicitacao.sinal_status !== "pendente") {
    return c.json({ error: "Esta solicitação não tem sinal pendente." }, 400);
  }
  await run(
    "UPDATE solicitacoes SET sinal_status = 'confirmado', updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
    [id, tenant],
  );
  return c.json({ ok: true });
});

/* ---------- Orçamentos ---------- */

ownerRoutes.get("/api/owner/orcamentos", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const solicitacaoId = Number(c.req.query("solicitacao_id") ?? 0);
  const rows = await listOrcamentos(tenant, solicitacaoId > 0 ? solicitacaoId : undefined);
  return c.json({ orcamentos: rows });
});

ownerRoutes.get("/api/owner/orcamentos/:id", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const orcamento = await getOrcamento(tenant, Number(c.req.param("id")));
  if (!orcamento) return c.json({ error: "Orçamento não encontrado." }, 404);
  const itens = await listItens(tenant, orcamento.id);
  return c.json({ ...orcamento, itens });
});

ownerRoutes.post("/api/owner/orcamentos", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as {
    solicitacao_id?: number;
    itens?: Array<{ descricao?: string; quantidade?: number; valor_unitario?: number; tipo?: string }>;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  const permissao = await podeCriarNovo(tenant);
  if (!permissao.ok) {
    return c.json({ error: mensagemBloqueio(), plano: permissao.estado }, 402);
  }
  const itens = (body.itens ?? []).map((i) => ({
    descricao: String(i.descricao ?? ""),
    quantidade: Number(i.quantidade ?? 0),
    valor_unitario: Number(i.valor_unitario ?? 0),
    tipo: (i.tipo === "material" ? "material" : "mao_de_obra") as "mao_de_obra" | "material",
  }));
  const result = await criarOrcamento(tenant, Number(body.solicitacao_id ?? 0), itens);
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json({ ok: true, orcamento: result.orcamento }, 201);
});

ownerRoutes.post("/api/owner/orcamentos/:id/enviar", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const id = Number(c.req.param("id"));
  const result = await enviarOrcamento(tenant, id);
  if (!result.ok) return c.json({ error: result.error }, 400);
  const orcamento = await getOrcamento(tenant, id);
  const solicitacao = orcamento ? await getSolicitacao(tenant, orcamento.solicitacao_id) : null;
  const settings = await getSettings(tenant);
  const shopName = nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  let whatsapp_link = "";
  let mensagem = "";
  if (solicitacao && orcamento) {
    mensagem = mensagemOrcamento({
      shopName,
      clientName: solicitacao.cliente_name,
      identifier: solicitacao.identifier,
      total: orcamento.total,
      abatimento: orcamento.taxa_visita_abatimento,
      validadeAte: orcamento.validade_ate,
    });
    whatsapp_link = waMeLink(solicitacao.cliente_phone, mensagem);
    await enfileirarOrcamento(tenant, solicitacao.cliente_id, solicitacao.cliente_phone, mensagem);
  }
  return c.json({ ok: true, orcamento, mensagem, whatsapp_link });
});

ownerRoutes.post("/api/owner/orcamentos/:id/responder", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const id = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => null) as {
    resposta?: string; pedir_sinal?: boolean;
  } | null;
  const resposta = body?.resposta === "recusado" ? "recusado" : "aprovado";
  const result = await responderOrcamento(
    tenant, id, resposta, (c.env ?? {}) as Record<string, unknown>, body?.pedir_sinal === true,
  );
  if (!result.ok) return c.json({ error: result.error }, 400);
  return c.json({ ok: true, ...result });
});

/* ---------- Visitas ---------- */

ownerRoutes.get("/api/owner/visitas", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  await ensureSeeded();
  const tenant = tenantId(c);
  const data = c.req.query("data") ?? todayISO();
  const rows = await listVisitasForDate(tenant, data);
  return c.json({ visitas: rows });
});

ownerRoutes.post("/api/owner/visitas", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as {
    solicitacao_id?: number; prestador_id?: number; tipo?: string;
    data?: string; hora?: string; duracao_min?: number; endereco?: string;
    cobrar_taxa_visita?: boolean;
  } | null;
  if (!body) return c.json({ error: "Dados inválidos." }, 400);
  const result = await agendarVisita({
    tenant,
    solicitacaoId: Number(body.solicitacao_id ?? 0),
    prestadorId: Number(body.prestador_id ?? 0),
    tipo: body.tipo === "execucao" ? "execucao" : "tecnica",
    data: String(body.data ?? ""),
    hora: String(body.hora ?? ""),
    duracaoMin: body.duracao_min ? Number(body.duracao_min) : undefined,
    endereco: body.endereco,
    cobrarTaxaVisita: body.cobrar_taxa_visita,
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  const settings = await getSettings(tenant);
  const shopName = nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  const visita = await carregarVisitaFila(tenant, result.visitaId!);
  if (visita) await gerarFilaParaVisita(tenant, shopName, visita, settings.lembrete_janelas);
  return c.json({ ok: true, id: result.visitaId, visita: await getVisita(tenant, result.visitaId!) }, 201);
});

ownerRoutes.post("/api/owner/visitas/:id/cancelar", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const id = Number(c.req.param("id"));
  const ok = await cancelarVisita(tenant, id);
  if (!ok) return c.json({ error: "Visita não encontrada ou já encerrada." }, 400);
  await cancelarFilaPendente(tenant, id);
  return c.json({ ok: true });
});

/* ---------- Cadastros ---------- */

/** Só texto, número, sim/não ou vazio: um objeto no corpo dava 500 no banco. */
function valoresSimples(body: Record<string, unknown>, cols: string[]): boolean {
  return cols.every((col) => {
    const v = body[col];
    return v === undefined || v === null || ["string", "number", "boolean"].includes(typeof v);
  });
}

function simples(v: unknown): unknown {
  return typeof v === "boolean" ? (v ? 1 : 0) : v;
}

function crud(table: string, cols: string[], required: string[], defaults: Record<string, unknown> = {}) {
  const r = new Hono();
  r.get("/", async (c) => {
    if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
    await ensureSeeded();
    const tenant = tenantId(c);
    const rows = await query(`SELECT * FROM ${table} WHERE tenant_id = ? ORDER BY id`, [tenant]);
    return c.json({ [table]: rows });
  });
  r.post("/", async (c) => {
    if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
    const tenant = tenantId(c);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return c.json({ error: "Dados inválidos." }, 400);
    for (const col of required) {
      if (body[col] === undefined || body[col] === null || String(body[col]).trim() === "") {
        return c.json({ error: `Informe ${col}.` }, 400);
      }
    }
    if (!valoresSimples(body, cols)) return c.json({ error: "Dados inválidos." }, 400);
    const values = cols.map((col) => simples(body[col] ?? defaults[col] ?? null));
    const res = await run(
      `INSERT INTO ${table} (tenant_id, ${cols.join(", ")}) VALUES (?, ${cols.map(() => "?").join(", ")})`,
      [tenant, ...values],
    );
    return c.json({ ok: true, id: Number(res.lastInsertRowid) }, 201);
  });
  r.put("/:id", async (c) => {
    if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
    const tenant = tenantId(c);
    const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return c.json({ error: "Dados inválidos." }, 400);
    if (!valoresSimples(body, cols)) return c.json({ error: "Dados inválidos." }, 400);
    const sets = cols.filter((col) => body[col] !== undefined).map((col) => `${col} = ?`);
    if (sets.length === 0) return c.json({ error: "Nada para atualizar." }, 400);
    const values = cols.filter((col) => body[col] !== undefined).map((col) => simples(body[col]));
    await run(
      `UPDATE ${table} SET ${sets.join(", ")}, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?`,
      [...values, Number(c.req.param("id")), tenant],
    );
    return c.json({ ok: true });
  });
  r.delete("/:id", async (c) => {
    if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
    const tenant = tenantId(c);
    await run(`DELETE FROM ${table} WHERE id = ? AND tenant_id = ?`, [Number(c.req.param("id")), tenant]);
    return c.json({ ok: true });
  });
  return r;
}

ownerRoutes.route("/api/owner/clientes", crud(
  "clientes",
  ["name", "email", "phone", "endereco_padrao", "nao_receber_whatsapp"],
  ["name", "phone"],
  { email: "", endereco_padrao: "", nao_receber_whatsapp: 0 },
));
ownerRoutes.route("/api/owner/prestadores", crud(
  "prestadores",
  ["name", "email", "area", "color"],
  ["name"],
  { email: "", area: "hidraulica", color: "#12663D" },
));
ownerRoutes.route("/api/owner/tipos-servico", crud(
  "tipos_servico",
  ["nome", "descricao", "area", "pede_visita_tecnica", "ativo"],
  ["nome"],
  { descricao: "", area: "hidraulica", pede_visita_tecnica: 1, ativo: 1 },
));

ownerRoutes.post("/api/owner/clientes/:id/opt-out", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const clienteId = Number(c.req.param("id"));
  const body = await c.req.json().catch(() => null) as { nao_receber_whatsapp?: boolean } | null;
  await run(
    "UPDATE clientes SET nao_receber_whatsapp = ? WHERE id = ? AND tenant_id = ?",
    [body?.nao_receber_whatsapp ? 1 : 0, clienteId, tenant],
  );
  return c.json({ ok: true });
});
