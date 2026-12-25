/**
 * Auth do dono — token por tenant, segredo guardado no D1 (`owner_auth`).
 *
 * Cada tenant tem uma linha em `owner_auth` com o segredo que assina o token
 * dele e, quando o dono usa PIN, o hash do PIN (PBKDF2, core/cripto.ts).
 * Contas de e-mail/senha ou Google têm a linha com `pin_hash` vazio.
 *
 * Não existe modo aberto: sem token válido do próprio tenant, as rotas do
 * dono respondem 401, mesmo que a empresa ainda não tenha PIN. Também não
 * existe mais Cloudflare Access nem PIN/segredo global por variável de
 * ambiente (FACIN_OWNER_PIN/FACIN_JWT_SECRET): um PIN do Worker valeria para
 * todas as empresas, e o Access aceitava o tenant de qualquer header.
 *
 * O token só vale se foi assinado com o `jwt_secret` do tenant do claim. Se
 * o pedido traz um tenant explícito (`?tenant=` ou `x-facin-tenant`), ele
 * tem de ser o mesmo do claim.
 */
import { get, query, run } from "../db.ts";
import { signOwnerToken, verifyOwnerToken, hashPin, verifyPin, hashLegado, isValidPin, isValidPinNovo, generateJwtSecret } from "../core/cripto.ts";
import { DEFAULT_TENANT, normalizarTenant } from "./tenancy.ts";

export interface OwnerClaims {
  tenant: string;
  iss?: string;
}

export { isValidPin, isValidPinNovo, generateJwtSecret };

interface OwnerAuthRow {
  pin_hash: string;
  jwt_secret: string;
}

type Ctx = {
  env?: Record<string, unknown>;
  req?: { header?: (name: string) => string | undefined; query?: (name: string) => string | undefined | null };
  set?: (key: string, value: unknown) => void;
};

async function getOwnerAuth(tenant: string): Promise<OwnerAuthRow | null> {
  const row = await get<OwnerAuthRow>(
    "SELECT pin_hash, jwt_secret FROM owner_auth WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  return row ?? null;
}

/**
 * Garante a linha em owner_auth do tenant com um jwt_secret persistido.
 * pin_hash vazio: só reserva o segredo da conta (não conta como PIN).
 * Sempre devolve o segredo GUARDADO — nunca um valor só gerado em memória.
 * Só é chamada depois de a conta estar autenticada (cadastro/login/Google).
 */
export async function ensureOwnerAuthSecret(tenant: string): Promise<string> {
  const existing = await getOwnerAuth(tenant);
  if (existing?.jwt_secret) return existing.jwt_secret;
  await run(
    "INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)",
    [tenant, generateJwtSecret()],
  );
  const row = await getOwnerAuth(tenant);
  if (!row?.jwt_secret) {
    throw new Error("Não foi possível criar o segredo da conta.");
  }
  return row.jwt_secret;
}

/** O tenant já tem PIN? Uma linha de owner_auth com pin_hash vazio (conta
 * de e-mail/Google) NÃO conta como PIN. */
export async function ownerHasPin(_c: unknown, tenant: string): Promise<boolean> {
  const row = await getOwnerAuth(tenant);
  return row !== null && row.pin_hash !== "";
}

/**
 * Primeiro PIN do tenant piloto (`default`), só numa instalação nova, quando
 * ainda não existe nenhuma linha em `owner_auth`. Empresas de verdade nascem
 * no cadastro já com a linha criada, então nunca passam por aqui, e ninguém
 * "reserva" ou toma uma empresa criando um PIN para ela. A rota ainda exige
 * o segredo do suporte (`suporteAutorizado`): sem ele, o primeiro anônimo a
 * abrir um banco vazio ficaria com o piloto.
 */
export async function podeCriarPrimeiroPin(tenant: string): Promise<boolean> {
  if (tenant !== DEFAULT_TENANT) return false;
  const any = await get<{ count: number }>("SELECT COUNT(*) as count FROM owner_auth").catch(() => null);
  return (any?.count ?? 0) === 0;
}

/**
 * Cria o PIN do dono do piloto. `status` 404 quando o tenant não pode criar
 * PIN por aqui, 409 quando já existe acesso, 400 quando o PIN é inválido.
 * Nunca sobrescreve uma linha existente de `owner_auth`.
 */
export async function setupOwnerPin(
  _c: unknown,
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; status?: 400 | 404 | 409; error?: string }> {
  if (await getOwnerAuth(tenant)) return { ok: false, status: 409, error: "O acesso desta empresa já está criado — entre com o PIN ou com a conta." };
  if (!(await podeCriarPrimeiroPin(tenant))) {
    return { ok: false, status: 404, error: "Empresa não encontrada. Para criar a sua, faça o cadastro com e-mail e senha." };
  }
  if (!isValidPinNovo(pin)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const res = await run(
    "INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, ?, ?)",
    [tenant, await hashPin(pin), generateJwtSecret()],
  );
  if (!res.changes) return { ok: false, status: 409, error: "O acesso desta empresa já está criado — entre com o PIN ou com a conta." };
  return { ok: true };
}

/** Comparação em tempo constante de dois textos (segredo do suporte). */
function mesmoTexto(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * O pedido traz o segredo do suporte (`x-facin-suporte` igual ao
 * FACIN_SUPORTE_TOKEN do Worker, com 16 caracteres ou mais)?
 */
export function suporteAutorizado(c: Ctx): boolean {
  const segredo = typeof c.env?.FACIN_SUPORTE_TOKEN === "string" ? c.env.FACIN_SUPORTE_TOKEN : "";
  if (segredo.length < 16) return false;
  return mesmoTexto(c.req?.header?.("x-facin-suporte") ?? "", segredo);
}

/**
 * PIN de uma empresa que entrou pela conta (e-mail/Google): só com o token
 * do dono, e só quando ainda não há PIN. Trocar um PIN existente é
 * `trocarPin`, que pede o PIN atual ou a senha da conta.
 */
export async function criarPinDaConta(
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; status?: 400 | 409; error?: string }> {
  if (!isValidPinNovo(pin)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const res = await run(
    "UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ? AND pin_hash = ''",
    [await hashPin(pin), tenant],
  );
  if (!res.changes) return { ok: false, status: 409, error: "PIN já criado para esta empresa." };
  return { ok: true };
}

/**
 * Troca o PIN (ou cria, se ainda não há) de quem já está logado. Pede o PIN
 * atual OU a senha da conta: um token roubado sozinho não troca o PIN nem
 * tira o dono. Depois da troca o `jwt_secret` muda (tokens antigos param de
 * valer) e um token novo volta para quem trocou.
 */
export async function trocarPin(
  tenant: string,
  pinNovo: string,
  prova: { pinAtual?: string; senha?: string },
): Promise<{ ok: boolean; status?: 400 | 403; error?: string; token?: string }> {
  if (!isValidPinNovo(pinNovo)) return { ok: false, status: 400, error: "PIN inválido. Use de 6 a 8 dígitos." };
  const row = await getOwnerAuth(tenant);
  if (!row) return { ok: false, status: 403, error: "Confirme com o PIN atual ou a senha da conta." };
  let confirmado = false;
  const pinAtual = String(prova.pinAtual ?? "");
  if (pinAtual && row.pin_hash && isValidPin(pinAtual)) confirmado = await verifyPin(pinAtual, row.pin_hash);
  const senha = String(prova.senha ?? "");
  if (!confirmado && senha) {
    const contas = await query<{ senha_hash: string }>(
      "SELECT senha_hash FROM tenant_contas WHERE tenant_id = ? AND senha_hash <> ''", [tenant],
    );
    for (const conta of contas) {
      if (await verifyPin(senha, conta.senha_hash)) { confirmado = true; break; }
    }
  }
  if (!confirmado) return { ok: false, status: 403, error: "PIN atual ou senha incorretos." };
  const segredo = generateJwtSecret();
  await run(
    "UPDATE owner_auth SET pin_hash = ?, jwt_secret = ?, updated_at = datetime('now') WHERE tenant_id = ?",
    [await hashPin(pinNovo), segredo, tenant],
  );
  return { ok: true, token: await signOwnerToken(segredo, tenant, 24 * 60 * 60) };
}

/** Valida o PIN e devolve o token de sessão (24h). Hash antigo é refeito em PBKDF2. */
export async function loginOwnerPin(
  _c: unknown,
  tenant: string,
  pin: string,
): Promise<{ ok: boolean; token?: string; error?: string }> {
  if (!isValidPin(pin)) return { ok: false, error: "PIN inválido." };
  const row = await getOwnerAuth(tenant);
  if (!row || !row.pin_hash) return { ok: false, error: "Nenhum PIN criado para esta empresa." };
  if (!(await verifyPin(pin, row.pin_hash))) {
    return { ok: false, error: "PIN incorreto." };
  }
  if (hashLegado(row.pin_hash)) {
    await run("UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?", [await hashPin(pin), tenant])
      .catch(() => undefined);
  }
  return { ok: true, token: await signOwnerToken(row.jwt_secret, tenant, 24 * 60 * 60) };
}

/** Tenant explícito na URL (?tenant=) ou no header x-facin-tenant. */
function explicitRequestTenant(c: Ctx): string | null {
  try {
    const fromQuery = normalizarTenant(c.req?.query?.("tenant"));
    if (fromQuery) return fromQuery;
  } catch { /* sem query */ }
  return normalizarTenant(c.req?.header?.("x-facin-tenant")) || null;
}

/**
 * Valida o token do dono de um pedido. Devolve os claims ou null.
 * Só o Bearer assinado com o segredo do tenant do claim passa, e o tenant
 * explícito do pedido (se houver) tem de ser o mesmo. Sem token, null.
 */
export async function verifyOwner(c: Ctx): Promise<OwnerClaims | null> {
  const auth = c.req?.header?.("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const payload = parseOwnerToken(token);
  const tenant = typeof payload?.tenant === "string" ? payload.tenant : "";
  if (!tenant) return null;
  const explicit = explicitRequestTenant(c);
  if (explicit && explicit !== tenant) return null;
  const row = await getOwnerAuth(tenant);
  if (!row?.jwt_secret) return null;
  if (!(await verifyOwnerToken(token, row.jwt_secret, tenant))) return null;
  try { c.set?.("tenantId", tenant); } catch { /* contexto sem Variables */ }
  return { tenant, iss: "facin" };
}

/** Guarda de rota do dono: sem login válido, null (a rota responde 401). */
export async function requireOwner(c: Ctx): Promise<OwnerClaims | null> {
  return verifyOwner(c);
}

/** Guarda das rotas `/api/owner/*`. Mesma regra de `requireOwner`. */
export async function requireOwnerStrict(c: Ctx): Promise<OwnerClaims | null> {
  return verifyOwner(c);
}

/** Decodifica o token (sem verificar) só para saber de qual tenant buscar o segredo. */
export function parseOwnerToken(token: string): { tenant?: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)), (ch) => ch.charCodeAt(0)),
      ),
    ) as { tenant?: string };
    return payload;
  } catch {
    return null;
  }
}
