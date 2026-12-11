/** Cliente HTTP mínimo do facin-encanador (fetch + JSON). */

const TOKEN_KEY = "facin_token";
const TENANT_KEY = "facin_tenant";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null, tenant?: string): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (tenant) localStorage.setItem(TENANT_KEY, tenant);
    if (!token) localStorage.removeItem(TENANT_KEY);
  } catch { /* sem storage: segue sem sessão */ }
}

export function getTenant(): string | null {
  try {
    return localStorage.getItem(TENANT_KEY);
  } catch {
    return null;
  }
}

/** Tenant da URL pública (?tenant= ou /p/<slug>). */
export function tenantFromLocation(): string {
  try {
    const q = new URLSearchParams(window.location.search).get("tenant");
    if (q && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(q)) return q;
    const parts = window.location.pathname.split("/").filter(Boolean);
    if (parts[0] === "p" && parts[1] && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(parts[1])) {
      return parts[1];
    }
  } catch { /* sem window */ }
  return "";
}

function withTenantQuery(path: string): string {
  const tenant = tenantFromLocation() || getTenant() || "";
  if (!tenant) return path;
  if (/[?&]tenant=/.test(path)) return path;
  return path.includes("?") ? `${path}&tenant=${encodeURIComponent(tenant)}` : `${path}?tenant=${encodeURIComponent(tenant)}`;
}

export async function api<T>(method: string, path: string, body?: unknown, opts?: { timeoutMs?: number }): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const tenant = getTenant() || tenantFromLocation();
  if (tenant) headers["x-facin-tenant"] = tenant;
  const timeoutMs = opts?.timeoutMs ?? 12_000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(withTenantQuery(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Erro ${res.status}`);
    }
    return data as T;
  } catch (e) {
    if ((e as Error).name === "AbortError") {
      throw new Error("A requisição demorou demais. Tente de novo.");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export interface TipoServico {
  id: number;
  nome: string;
  descricao: string;
  area: string;
  pede_visita_tecnica: number;
}

export interface Prestador {
  id: number;
  name: string;
  area: string;
  color?: string;
}

export interface Cliente {
  id: number;
  name: string;
  email: string;
  phone: string;
  endereco_padrao?: string;
  nao_receber_whatsapp?: number;
}

export interface Solicitacao {
  id: number;
  identifier: string;
  cliente_id: number;
  tipo_servico_id: number;
  endereco: string;
  descricao_problema: string;
  status: string;
  status_em: string;
  total: number;
  forma_pagamento: string;
  taxa_visita_cobrada: number;
  taxa_visita_abatida: number;
  sinal_valor: number;
  sinal_status: string;
  cliente_name?: string;
  cliente_phone?: string;
  tipo_servico_nome?: string;
  tipo_servico_area?: string;
}

export interface Orcamento {
  id: number;
  solicitacao_id: number;
  validade_ate: string;
  total: number;
  taxa_visita_abatimento: number;
  status: string;
}

export interface Visita {
  id: number;
  solicitacao_id: number;
  prestador_id: number;
  tipo: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  endereco: string;
  status: string;
  prestador_name?: string;
  identifier?: string;
  cliente_name?: string;
}

export interface FilaItem {
  id: number;
  visita_id: number;
  identifier: string;
  cliente_name: string;
  cliente_phone: string;
  tipo: string;
  janela_min: number | null;
  mensagem: string;
  enviar_apos: string;
  status: string;
  whatsapp_link: string;
  scheduled_date: string;
  start_time: string;
}

export type FasePlano = "ilimitado" | "livre" | "aviso" | "carencia" | "bloqueado";

export interface EstadoPlano {
  plano: "gratis" | "pago";
  ativado_em: string;
  valido_ate: string;
  mes: string;
  metrica: string;
  usados: number;
  teto: number | null;
  fase: FasePlano;
  carencia_ate: string;
  marca_facin: boolean;
  usuarios_painel: number;
  recursos_pagos: string[];
  precos_proposta: {
    mensal: number;
    mensalNoAnual: number;
    equipeMensal: number;
    equipeTecnicos: number;
    usuarioExtraMensal: number;
    mesAvulso: number;
  };
  carencia_horas: number;
}
