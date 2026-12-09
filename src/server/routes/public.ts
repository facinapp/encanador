/**
 * Rotas públicas — solicitação de serviço, sem login.
 *
 * Tudo aqui é público por natureza: tipos de serviço, dados da empresa e
 * a solicitação em si. O tenant vem de `?tenant=` (vitrine) ou do host.
 * Nada aqui toca dado do dono.
 */
import { Hono } from "hono";
import { get, query } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { getSettings } from "../lib/settings.ts";
import { createSolicitacao } from "../lib/create-solicitacao.ts";
import { getSolicitacaoByIdentifier, listSolicitacoesForCliente } from "../lib/solicitacoes.ts";
import { digitsOnly, isValidPhoneBR } from "../../shared/format.ts";
import { ensureSeeded } from "../seed.ts";

export const publicRoutes = new Hono();

publicRoutes.get("/api/public/loja", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  const shopName = (c.env?.FACIN_SHOP_NAME as string) || settings.nome || "Encanador Piloto";
  return c.json({
    tenant,
    nome: settings.nome || shopName,
    whatsapp: settings.whatsapp,
    endereco: settings.endereco,
    horarios: settings.horarios,
    taxa_visita: settings.taxa_visita,
    pix: {
      configurado: Boolean(c.env?.FACIN_PIX_CHAVE && c.env?.FACIN_PIX_NOME && c.env?.FACIN_PIX_CIDADE),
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
    origem: "solicitacao_publica",
  });
  if (!result.ok) return c.json({ error: result.error }, 400);
  const solicitacao = await getSolicitacaoByIdentifier(tenant, result.identifier!);
  return c.json({
    ok: true,
    identifier: result.identifier,
    solicitacao,
  }, 201);
});

publicRoutes.get("/api/public/minhas-solicitacoes", async (c) => {
  await ensureSeeded();
  const tenant = tenantId(c);
  const telefone = digitsOnly(c.req.query("telefone") ?? "");
  if (!isValidPhoneBR(telefone)) return c.json({ error: "Informe o telefone com DDD." }, 400);
  const cliente = await get<{ id: number }>(
    "SELECT id FROM clientes WHERE tenant_id = ? AND phone = ?", [tenant, telefone],
  );
  if (!cliente) return c.json({ solicitacoes: [] });
  const rows = await listSolicitacoesForCliente(tenant, cliente.id);
  return c.json({ solicitacoes: rows });
});

publicRoutes.get("/api/public/auth-config", async (c) => {
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  return c.json({
    tenant,
    google: true,
    emailSenha: true,
    pin: true,
    shopName: settings.nome || (c.env?.FACIN_SHOP_NAME as string) || "Encanador Piloto",
  });
});

publicRoutes.get("/api/public/tenant", async (c) => {
  const tenant = tenantId(c);
  const row = await get<{ nome: string; whatsapp: string }>(
    "SELECT nome, whatsapp FROM tenants WHERE tenant_id = ?", [tenant],
  ).catch(() => null);
  return c.json({ tenant, nome: row?.nome ?? "", whatsapp: row?.whatsapp ?? "" });
});
