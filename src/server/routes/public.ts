/**
 * Rotas públicas — solicitação de serviço, sem login.
 *
 * Tudo aqui é público por natureza: tipos de serviço, dados da empresa e
 * a solicitação em si. O tenant vem de `?tenant=` (vitrine) ou do host.
 * Nada aqui toca dado do dono. Catálogo e confirmação sempre filtram
 * por tenant_id: nenhum item de outro tenant vaza.
 *
 * O encanador vai à casa do cliente: nenhuma rota pública devolve
 * endereço, descrição do problema, valores, Pix, nome ou telefone de
 * cliente. Consultar ou cancelar exige o número do pedido (SOL-N) E o
 * telefone; não existe lista de pedidos só pelo telefone. A resposta é só
 * número, tipo de serviço, status e data.
 *
 * Limites (core/limite.ts): pedir serviço, 10 por hora por IP e empresa
 * (sem teto por empresa, que deixaria um estranho travar a loja); consultar
 * e cancelar, 10 a cada 15 min por IP. Empresa que não existe: 404, antes
 * de ler plano ou configurações.
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { getSettings, nomeDaLoja, pixDaLoja, whatsappDaLoja } from "../lib/settings.ts";
import { createSolicitacao } from "../lib/create-solicitacao.ts";
import {
  getSolicitacaoByIdentifier, canTransition, setStatus, statusLabel,
  type SolicitacaoRow,
} from "../lib/solicitacoes.ts";
import { digitsOnly, isValidPhoneBR } from "../../shared/format.ts";
import { ensureSeeded } from "../seed.ts";
import { getPlano } from "../lib/plano.ts";
import { PLANO_CONFIG } from "../lib/plano-config.ts";
import { tenantExiste } from "../lib/slug.ts";
import { LIMITE_PUBLICO, LIMITE_CONSULTA, ipDoPedido, tentar, devolverTentativa, mensagemBloqueio } from "../core/limite.ts";

export const publicRoutes = new Hono();

// Empresa que não existe (sem linha em `tenants` e não é o piloto): 404
// antes de qualquer leitura de plano, uso, thelinkpays ou gravação.
publicRoutes.use("/api/public/*", async (c, next) => {
  if (!(await tenantExiste(tenantId(c)))) return c.json({ error: "Empresa não encontrada." }, 404);
  await next();
});

/** Conta a consulta/cancelamento deste IP; devolve os segundos de espera (0 = pode). */
function esperaConsulta(c: Parameters<typeof ipDoPedido>[0]): Promise<number> {
  return tentar([[`consulta:${ipDoPedido(c)}`, LIMITE_CONSULTA]]);
}

async function nomePublico(tenant: string, c: { env?: Record<string, unknown> }): Promise<string> {
  return nomeDaLoja(tenant, await getSettings(tenant), c.env);
}

/**
 * O que uma rota pública mostra de uma solicitação. Sem endereço, sem
 * descrição, sem valores, sem nome ou telefone do cliente.
 */
function solicitacaoPublica(s: SolicitacaoRow & { created_at?: string }) {
  return {
    id: s.id,
    identifier: s.identifier,
    status: s.status,
    status_label: statusLabel(s.status),
    tipo_servico_nome: s.tipo_servico_nome ?? "",
    created_at: s.created_at ?? "",
  };
}

publicRoutes.get("/api/public/loja", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  const nome = nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  return c.json({
    tenant,
    nome,
    whatsapp: whatsappDaLoja(settings, tenant, c.env as Record<string, unknown> | undefined),
    endereco: settings.endereco,
    horarios: settings.horarios,
    taxa_visita: settings.taxa_visita,
    marca_facin: (await getPlano(tenant)).plano === "gratis",
    marca_atribuicao: PLANO_CONFIG.marcaAtribuicao,
    pix: {
      configurado: pixDaLoja(settings, tenant, c.env as Record<string, unknown> | undefined, nome) !== null,
    },
  });
});

publicRoutes.get("/api/public/tipos-servico", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const rows = await query(
    `SELECT id, nome, descricao, area, pede_visita_tecnica
     FROM tipos_servico WHERE tenant_id = ? AND ativo = 1 ORDER BY area, nome`,
    [tenant],
  );
  return c.json({ tipos: rows });
});

publicRoutes.get("/api/public/prestadores", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const rows = await query(
    "SELECT id, name, area, color FROM prestadores WHERE tenant_id = ? ORDER BY name",
    [tenant],
  );
  return c.json({ prestadores: rows });
});

publicRoutes.post("/api/public/solicitacoes", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const chave = `pub:${tenant}:${ipDoPedido(c)}`;
  const espera = await tentar([[chave, LIMITE_PUBLICO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const body = await c.req.json().catch(() => null) as {
    nome?: string; telefone?: string; email?: string;
    tipo_servico_id?: number; endereco?: string; descricao_problema?: string;
  } | null;
  if (!body) {
    await devolverTentativa(chave);
    return c.json({ error: "Dados inválidos." }, 400);
  }
  const result = await createSolicitacao({
    tenant,
    nome: body.nome ?? "",
    telefone: body.telefone ?? "",
    email: body.email ?? "",
    tipoServicoId: Number(body.tipo_servico_id ?? 0),
    endereco: body.endereco ?? "",
    descricaoProblema: body.descricao_problema ?? "",
    origem: "solicitacao_publica",
  });
  if (!result.ok) {
    // Formulário com erro não criou nada: não gasta o limite de quem digitou errado.
    await devolverTentativa(chave);
    return c.json({ error: result.error }, 400);
  }
  const solicitacao = await getSolicitacaoByIdentifier(tenant, result.identifier!);
  return c.json({
    ok: true,
    identifier: result.identifier,
    solicitacao: solicitacao ? solicitacaoPublica(solicitacao) : null,
  }, 201);
});

publicRoutes.get("/api/public/solicitacoes/:identifier", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const identifier = String(c.req.param("identifier") ?? "").trim().toUpperCase();
  const telefone = digitsOnly(c.req.query("telefone") ?? "");
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  const espera = await esperaConsulta(c);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const solicitacao = await getSolicitacaoByIdentifier(tenant, identifier);
  if (!solicitacao) return c.json({ error: "Solicitação não encontrada." }, 404);
  if (digitsOnly(solicitacao.cliente_phone) !== telefone) {
    return c.json({ error: "Solicitação não encontrada." }, 404);
  }
  return c.json({ solicitacao: solicitacaoPublica(solicitacao) });
});

publicRoutes.post("/api/public/solicitacoes/:identifier/cancelar", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const identifier = String(c.req.param("identifier") ?? "").trim().toUpperCase();
  const body = await c.req.json().catch(() => null) as { telefone?: string } | null;
  const telefone = digitsOnly(body?.telefone ?? c.req.query("telefone") ?? "");
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  const espera = await esperaConsulta(c);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const solicitacao = await getSolicitacaoByIdentifier(tenant, identifier);
  if (!solicitacao || digitsOnly(solicitacao.cliente_phone) !== telefone) {
    return c.json({ error: "Solicitação não encontrada." }, 404);
  }
  if (solicitacao.status === "cancelada") {
    return c.json({ ok: true, solicitacao: solicitacaoPublica(solicitacao) });
  }
  if (!canTransition(solicitacao.status, "cancelada")) {
    return c.json({ error: "Esta solicitação não pode mais ser cancelada." }, 400);
  }
  await setStatus(tenant, solicitacao.id, "cancelada");
  const visitas = await query<{ id: number }>(
    "SELECT id FROM visitas WHERE tenant_id = ? AND solicitacao_id = ? AND status != 'cancelada'",
    [tenant, solicitacao.id],
  );
  for (const v of visitas) {
    await run(
      "UPDATE visitas SET status = 'cancelada', updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
      [v.id, tenant],
    );
    await run(
      "UPDATE lembretes_fila SET status = 'cancelado' WHERE tenant_id = ? AND visita_id = ? AND status = 'pendente'",
      [tenant, v.id],
    );
  }
  const updated = await getSolicitacaoByIdentifier(tenant, identifier);
  return c.json({ ok: true, solicitacao: updated ? solicitacaoPublica(updated) : null });
});

publicRoutes.get("/api/public/auth-config", async (c) => {
  const tenant = tenantId(c);
  const shopName = await nomePublico(tenant, c);
  return c.json({
    tenant,
    google: true,
    emailSenha: true,
    pin: true,
    shopName,
  });
});

publicRoutes.get("/api/public/tenant", async (c) => {
  const tenant = tenantId(c);
  const row = await get<{ nome: string; whatsapp: string }>(
    "SELECT nome, whatsapp FROM tenants WHERE tenant_id = ?", [tenant],
  ).catch(() => null);
  const settings = await getSettings(tenant);
  return c.json({
    tenant,
    nome: settings.nome || row?.nome || "",
    whatsapp: whatsappDaLoja(settings, tenant, c.env as Record<string, unknown> | undefined) || row?.whatsapp || "",
  });
});
