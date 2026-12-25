/**
 * Lista "Hora de voltar" — cliente sem serviço há tempo ou orçamento parado.
 */
import { Hono } from "hono";
import { tenantId } from "../lib/tenancy.ts";
import { requireOwner } from "../lib/auth.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";
import { listarRetorno } from "../lib/retencao.ts";
import { retornoMessage, waMeLink } from "../../shared/mensagens.ts";

export const retencaoRoutes = new Hono();

async function guard(c: Parameters<typeof requireOwner>[0]) {
  return (await requireOwner(c)) !== null;
}

retencaoRoutes.get("/api/retencao/retorno", async (c) => {
  if (!(await guard(c))) return c.json({ error: "Login necessário." }, 401);
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  const hoje = new Date().toISOString().slice(0, 10);
  const lista = await listarRetorno(tenant, settings.retorno_dias, hoje);
  const shopName = nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined);
  return c.json({
    lista: lista.map((r) => {
      const mensagem = retornoMessage({
        shopName,
        clientName: r.cliente_name,
        diasSemVisita: r.dias_sem_visita,
        motivo: r.motivo,
      });
      return {
        ...r,
        mensagem,
        whatsapp_link: waMeLink(r.cliente_phone, mensagem),
      };
    }),
  });
});
