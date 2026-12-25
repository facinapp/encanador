/**
 * Identificadores de solicitação — `SOL-N` (SOL-1, SOL-2, ...).
 *
 * O número vem de um contador ÚNICO do D1 (`_meta.solicitacao_counter`),
 * incrementado numa instrução só (UPDATE ... RETURNING), sem corrida entre
 * dois pedidos. Antes era um contador por empresa lido e depois gravado:
 * duas solicitações ao mesmo tempo pegavam o mesmo número e uma delas
 * falhava com erro 500, e a troca de endereço zerava o contador.
 *
 * Na primeira chamada de cada isolate, o contador é alinhado ao maior número
 * já usado, para nunca repetir um identificador emitido antes. O prefixo
 * vive em `_meta` (`solicitacao_prefix`).
 *
 * O número sozinho é adivinhável (quem faz um pedido vê o número atual e
 * chega no do vizinho em poucas tentativas). Por isso o código público tem
 * um sufixo aleatório de 30 bits: `SOL-123-K7Q2MX`. A página pública só
 * aceita esse formato; os códigos antigos (`SOL-123`) continuam no painel do
 * dono, mas não abrem nada na página pública.
 */
import { get, run } from "../db.ts";

let alinhado = false;

async function alinharContador(): Promise<void> {
  await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('solicitacao_counter', '0')");
  const maior = await get<{ n: number | null }>(
    "SELECT MAX(CAST(SUBSTR(identifier, INSTR(identifier, '-') + 1) AS INTEGER)) as n FROM solicitacoes",
  );
  const n = Number(maior?.n ?? 0);
  if (Number.isFinite(n) && n > 0) {
    await run(
      "UPDATE _meta SET value = CAST(? AS TEXT) WHERE key = 'solicitacao_counter' AND CAST(value AS INTEGER) < ?",
      [n, n],
    );
  }
  alinhado = true;
}

/**
 * Alfabeto base32 de Crockford: sem I, L, O e U, que se confundem com 1, 0
 * e V. 32 símbolos = 5 bits cada; 6 símbolos = 30 bits.
 */
const ALFABETO = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const TAMANHO_SUFIXO = 6;

/** Sufixo aleatório do código público (crypto.getRandomValues, sem viés). */
export function sufixoAleatorio(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(TAMANHO_SUFIXO));
  let out = "";
  for (const b of bytes) out += ALFABETO[b & 31];
  return out;
}

/** Código no formato novo (`SOL-123-K7Q2MX`)? Só ele vale na página pública. */
export const CODIGO_PUBLICO_RE = /^[A-Z]{2,8}-\d{1,12}-[0-9A-HJKMNP-TV-Z]{6}$/;

/**
 * Normaliza o que o cliente digitou: maiúsculas, sem espaços, e as letras
 * que o Crockford não usa viram o dígito parecido (O→0, I/L→1) só no sufixo.
 */
export function normalizarCodigo(valor: string): string {
  const limpo = String(valor ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const partes = limpo.split("-");
  if (partes.length !== 3) return limpo;
  partes[2] = partes[2].replace(/O/g, "0").replace(/[IL]/g, "1").replace(/U/g, "V");
  return partes.join("-");
}

/** Próximo identificador de solicitação (único no D1 inteiro). */
export async function nextSolicitacaoIdentifier(_tenant?: string): Promise<string> {
  if (!alinhado) await alinharContador();
  let row = await get<{ value: string }>(
    "UPDATE _meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'solicitacao_counter' RETURNING value",
  );
  if (!row) {
    // A linha do contador sumiu (banco novo no mesmo isolate): alinha de novo.
    await alinharContador();
    row = await get<{ value: string }>(
      "UPDATE _meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'solicitacao_counter' RETURNING value",
    );
  }
  const next = parseInt(row?.value ?? "", 10);
  if (!Number.isFinite(next)) throw new Error("Contador de solicitações indisponível.");
  const prefix = await get<{ value: string }>("SELECT value FROM _meta WHERE key = 'solicitacao_prefix'");
  return `${prefix?.value || "SOL"}-${next}-${sufixoAleatorio()}`;
}
