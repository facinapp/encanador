/**
 * Ativação manual do plano pela equipe do facin.app.
 *
 * Sem gateway e sem webhook: o suporte ativa o plano com o token
 * FACIN_SUPORTE_TOKEN (secret do Worker). Sem o secret, a rota fica
 * desligada (503). O dono não troca o próprio plano pelo painel. Tentativas
 * por IP têm o mesmo limite dos logins.
 */
import { Hono } from "hono";
import { get } from "../db.ts";
import { ativarPlano, estadoPlano } from "../lib/plano.ts";
import { LIMITE_IP, ipDoPedido, tentar, mensagemBloqueio } from "../core/limite.ts";

export const suporteRoutes = new Hono();

const TENANT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function mesmoToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

suporteRoutes.post("/api/suporte/plano", async (c) => {
  const env = (c.env ?? {}) as Record<string, unknown>;
  const segredo = typeof env.FACIN_SUPORTE_TOKEN === "string" ? env.FACIN_SUPORTE_TOKEN : "";
  if (segredo.length < 16) return c.json({ error: "Ativação manual desligada neste ambiente." }, 503);
  // Limite por IP antes de conferir o segredo: ninguém fica chutando o token.
  const espera = await tentar([[`suporte:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const enviado = c.req.header("x-facin-suporte") ?? "";
  if (!mesmoToken(enviado, segredo)) return c.json({ error: "Acesso negado." }, 401);

  const body = await c.req.json().catch(() => null) as {
    tenant?: string; plano?: string; valido_ate?: string; usuarios_extra?: number; observacao?: string;
  } | null;
  const tenant = String(body?.tenant ?? "").trim().toLowerCase();
  if (!TENANT_RE.test(tenant)) return c.json({ error: "Informe o tenant." }, 400);
  if (body?.plano !== "gratis" && body?.plano !== "pago") {
    return c.json({ error: "Plano deve ser gratis ou pago." }, 400);
  }
  const validoAte = String(body?.valido_ate ?? "").trim();
  if (validoAte && Number.isNaN(new Date(validoAte).getTime())) {
    return c.json({ error: "Data de validade inválida." }, 400);
  }
  const existe = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenants WHERE tenant_id = ?", [tenant]);
  if (!existe) return c.json({ error: "Empresa não encontrada." }, 404);

  await ativarPlano(tenant, {
    plano: body.plano,
    valido_ate: validoAte ? new Date(validoAte).toISOString() : "",
    usuarios_extra: Number(body?.usuarios_extra ?? 0),
    observacao: body?.observacao,
  });
  return c.json({ ok: true, tenant, estado: await estadoPlano(tenant) });
});
