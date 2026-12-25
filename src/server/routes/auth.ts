/**
 * Auth de tenants — cadastro de empresas, login e Google.
 *
 * Fluxos:
 *   - POST /api/auth/cadastro: cria a conta da empresa (e-mail + senha),
 *     o tenant com slug único, o seed próprio e a linha em owner_auth
 *     (jwt_secret novo, pin_hash vazio). Devolve token + tenant.
 *   - POST /api/auth/login: e-mail + senha -> token + tenant.
 *   - POST /api/auth/google: id_token do Google (GIS), conferido no Google
 *     (core/google.ts: assinatura, aud, iss, exp, e-mail verificado) ->
 *     conta pelo google_sub, ou cria a empresa na primeira vez. Um e-mail
 *     que já tem conta com senha NÃO é ligado ao Google (409): sem
 *     confirmação de e-mail no cadastro, quem cadastrou o e-mail de outra
 *     pessoa ficaria com a conta Google dela. Sem GOOGLE_CLIENT_ID, 503.
 *   - POST /api/auth/slug: troca o endereço do tenant uma vez só, antes do
 *     plano pago, movendo TODAS as tabelas do tenant numa transação. Nunca
 *     para um endereço em uso (lib/slug.ts), e o antigo fica reservado.
 *
 * Endereço do cadastro: o primeiro livre a partir do nome (`nome`, `nome-2`,
 * ...), olhando todas as tabelas e não só `tenants`. Assim nenhum cadastro
 * recebe o token de uma empresa antiga que só tem owner_auth.
 *
 * Limites (core/limite.ts, contados ANTES de conferir): login com 5
 * tentativas por e-mail ou 20 por IP em 15 min; cadastro (e-mail ou
 * Google) 5 por IP por hora. Cada bloqueio seguido dobra.
 *
 * O token é sempre um JWT HMAC assinado com owner_auth.jwt_secret do
 * tenant. Não há segredo derivado do e-mail.
 */
import { Hono } from "hono";
import { get, run } from "../db.ts";
import { tenantId, slugifyTenant, isValidTenantSlug } from "../lib/tenancy.ts";
import { signOwnerToken, hashPin, verifyPin, hashLegado } from "../core/cripto.ts";
import { verificarIdTokenGoogle } from "../core/google.ts";
import {
  LIMITE_CONTA, LIMITE_IP, LIMITE_CADASTRO, ipDoPedido, tentar,
  limparTentativas, mensagemBloqueio,
} from "../core/limite.ts";
import { ensureOwnerAuthSecret, requireOwner } from "../lib/auth.ts";
import { getPlano } from "../lib/plano.ts";
import { sincronizarPlano } from "../lib/thelinkpays.ts";
import { slugEmUso, moverTenant } from "../lib/slug.ts";
import { seedTenant } from "../seed.ts";
import { getSettings, nomeDaLoja } from "../lib/settings.ts";

export const authRoutes = new Hono();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function issueToken(tenant: string): Promise<string> {
  const secret = await ensureOwnerAuthSecret(tenant);
  return signOwnerToken(secret, tenant, 24 * 60 * 60);
}

/** Cria a empresa num endereço livre. Quem chama já conferiu que o e-mail não tem conta. */
async function criarTenantParaEmail(
  email: string, nomeEstudio: string, googleSub?: string,
): Promise<string> {
  let slug = slugifyTenant(nomeEstudio) || slugifyTenant(email.split("@")[0]);
  if (!isValidTenantSlug(slug)) slug = `empresa-${Date.now().toString(36)}`;
  let candidate = slug;
  let n = 2;
  while (await slugEmUso(candidate)) {
    candidate = `${slug}-${n++}`;
  }
  // Sem OR IGNORE: dois cadastros ao mesmo tempo no mesmo endereço, o
  // segundo falha aqui em vez de entrar na empresa do primeiro.
  await run("INSERT INTO tenants (tenant_id, nome, whatsapp) VALUES (?, ?, '')", [candidate, nomeEstudio]);
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash, google_sub) VALUES (?, ?, ?, '', ?)",
    [candidate, email, nomeEstudio, googleSub ?? ""],
  );
  await seedTenant(candidate);
  await ensureOwnerAuthSecret(candidate);
  return candidate;
}

authRoutes.post("/api/auth/cadastro", async (c) => {
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const body = await c.req.json().catch(() => null) as {
    email?: string; senha?: string; nome?: string; nome_estudio?: string; nome_empresa?: string;
  } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  const nomeEstudio = String(body?.nome_empresa ?? body?.nome_estudio ?? body?.nome ?? "").trim();
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
  if (nomeEstudio.length < 2) return c.json({ error: "Informe o nome da empresa." }, 400);
  const dupe = await get<{ email: string }>(
    "SELECT email FROM tenant_contas WHERE email = ?", [email],
  );
  if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);
  const tenant = await criarTenantParaEmail(email, nomeEstudio);
  const senhaHash = await hashPin(senha);
  await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [senhaHash, email]);
  const token = await issueToken(tenant);
  return c.json({ ok: true, token, tenant }, 201);
});

authRoutes.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null) as { email?: string; senha?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  if (!EMAIL_RE.test(email) || !senha) return c.json({ error: "E-mail ou senha inválidos." }, 400);
  const chaveConta = `senha:${email}`;
  const espera = await tentar([[chaveConta, LIMITE_CONTA], [`ip:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const conta = await get<{ tenant_id: string; senha_hash: string }>(
    "SELECT tenant_id, senha_hash FROM tenant_contas WHERE email = ?", [email],
  );
  if (!conta || !conta.senha_hash || !(await verifyPin(senha, conta.senha_hash))) {
    return c.json({ error: "E-mail ou senha incorretos." }, 401);
  }
  await limparTentativas(chaveConta);
  if (hashLegado(conta.senha_hash)) {
    await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [await hashPin(senha), email]);
  }
  const token = await issueToken(conta.tenant_id);
  return c.json({ ok: true, token, tenant: conta.tenant_id });
});

authRoutes.post("/api/auth/google", async (c) => {
  const clientId = (c.env as Record<string, unknown> | undefined)?.GOOGLE_CLIENT_ID;
  if (typeof clientId !== "string" || !clientId) {
    return c.json({ error: "O login com Google ainda não foi configurado — entre com e-mail e senha." }, 503);
  }
  const body = await c.req.json().catch(() => null) as { id_token?: string; nome_estudio?: string; nome_empresa?: string } | null;
  const claims = await verificarIdTokenGoogle(clientId, String(body?.id_token ?? ""));
  if (!claims) return c.json({ error: "Não consegui confirmar sua conta Google — tente de novo." }, 401);
  const porSub = await get<{ tenant_id: string }>(
    "SELECT tenant_id FROM tenant_contas WHERE google_sub = ? AND google_sub <> ''", [claims.sub],
  );
  if (porSub) {
    const token = await issueToken(porSub.tenant_id);
    return c.json({ ok: true, token, tenant: porSub.tenant_id });
  }
  const porEmail = await get<{ tenant_id: string; senha_hash: string; google_sub: string | null }>(
    "SELECT tenant_id, senha_hash, google_sub FROM tenant_contas WHERE email = ?", [claims.email],
  );
  if (porEmail) {
    // Conta com senha (ou com outro Google): não liga nem entra. Ligar pelo
    // e-mail deixaria quem cadastrou o e-mail da vítima dentro da conta dela.
    if (porEmail.senha_hash || porEmail.google_sub) {
      return c.json({ error: "Este e-mail já tem conta. Entre com e-mail e senha." }, 409);
    }
    // Conta antiga sem senha e sem Google (criada pelo Cloudflare Access):
    // o Google confirmou o e-mail, então liga.
    const ligou = await run(
      "UPDATE tenant_contas SET google_sub = ? WHERE email = ? AND senha_hash = '' AND (google_sub = '' OR google_sub IS NULL)",
      [claims.sub, claims.email],
    );
    if (!ligou.changes) return c.json({ error: "Este e-mail já tem conta. Entre com e-mail e senha." }, 409);
    const token = await issueToken(porEmail.tenant_id);
    return c.json({ ok: true, token, tenant: porEmail.tenant_id });
  }
  // Primeira entrada pelo Google cria a empresa: conta como cadastro.
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const nomeEstudio = String(body?.nome_empresa ?? body?.nome_estudio ?? claims.nome ?? "").trim() || "Minha empresa";
  const tenant = await criarTenantParaEmail(claims.email, nomeEstudio, claims.sub);
  const token = await issueToken(tenant);
  return c.json({ ok: true, token, tenant, created: true }, 201);
});

/**
 * Troca o endereço (slug) da empresa. Uma vez só, e antes do plano pago:
 * depois disso o endereço já está em cartão, anúncio e na conta do
 * thelinkpays (que é o tenant_id), e quem troca é o suporte. O plano é
 * conferido no thelinkpays antes (um pago que ainda não voltou ao painel
 * também conta). Move TODAS as tabelas do tenant numa transação só.
 *
 * Endereço novo em uso (qualquer linha em qualquer tabela, ou endereço
 * antigo de outra empresa): 409. Nada do endereço novo é apagado, fora as
 * linhas soltas de plano grátis e uso (lib/slug.ts).
 */
authRoutes.post("/api/auth/slug", async (c) => {
  const owner = await requireOwner(c as never);
  if (!owner) return c.json({ error: "Login necessário." }, 401);
  const tenant = owner.tenant;
  const body = await c.req.json().catch(() => null) as { slug?: string } | null;
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!isValidTenantSlug(slug)) return c.json({ error: "Slug inválido. Use letras minúsculas, números e hífen." }, 400);
  if (slug === tenant) return c.json({ error: "Este já é o endereço da empresa." }, 400);
  const atual = await get<{ slug_trocado_em: string }>(
    "SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?", [tenant],
  );
  if (!atual || atual.slug_trocado_em) {
    return c.json({ error: "O endereço já foi trocado uma vez. Para trocar de novo, fale com o suporte." }, 403);
  }
  await sincronizarPlano(tenant);
  if ((await getPlano(tenant)).plano === "pago") {
    return c.json({ error: "Com o plano pago ativo, a troca de endereço é feita pelo suporte." }, 403);
  }
  if (await slugEmUso(slug)) return c.json({ error: "Este endereço já está em uso." }, 409);
  try {
    await moverTenant(tenant, slug);
  } catch (err) {
    // Outro pedido pegou o endereço no meio: a transação voltou inteira.
    console.error("troca de endereço falhou", (err as Error).message);
    return c.json({ error: "Este endereço já está em uso." }, 409);
  }
  const token = await issueToken(slug);
  return c.json({ ok: true, tenant: slug, token });
});

authRoutes.get("/api/auth/me", async (c) => {
  const tenant = tenantId(c);
  const settings = await getSettings(tenant);
  return c.json({ tenant, shopName: nomeDaLoja(tenant, settings, c.env as Record<string, unknown> | undefined) });
});
