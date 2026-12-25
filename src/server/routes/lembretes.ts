/**
 * Fila de WhatsApp manual — listar, gerar e marcar enviado.
 */
import { Hono } from "hono";
import { tenantId } from "../lib/tenancy.ts";
import { requireOwner } from "../lib/auth.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";
import {
  listarFila, gerarFilaParaVisita, carregarVisitaFila, marcarFilaEnviada,
} from "../lib/lembretes.ts";

export const lembretesRoutes = new Hono();

async function guard(c: Parameters<typeof requireOwner>[0]) {
  return (await requireOwner(c)) !== null;
}

lembretesRoutes.get("/api/lembretes", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const fila = await listarFila(tenant);
  return c.json({ fila });
});

lembretesRoutes.post("/api/lembretes/gerar", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { visita_id?: number } | null;
  const visitaId = Number(body?.visita_id ?? 0);
  if (!visitaId) return c.json({ error: "Informe a visita." }, 400);
  const settings = await getSettings(tenant);
  const shopName = nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  const visita = await carregarVisitaFila(tenant, visitaId);
  if (!visita) return c.json({ error: "Visita não encontrada." }, 404);
  const total = await gerarFilaParaVisita(tenant, shopName, visita, settings.lembrete_janelas);
  return c.json({ ok: true, total });
});

lembretesRoutes.post("/api/lembretes/:id/enviado", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const ok = await marcarFilaEnviada(tenant, Number(c.req.param("id")));
  if (!ok) return c.json({ error: "Item não encontrado." }, 404);
  return c.json({ ok: true });
});
