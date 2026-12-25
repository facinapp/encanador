import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { hashPin } from "./core/cripto.ts";

// Rodada 3 da revisão independente: o que a segunda revisão deixou aberto.
// Cada teste falha no código de antes da rodada (conferido rodando este
// arquivo contra o commit do núcleo).

const SUPORTE = "suporte-segredo-de-teste-123";
const COM_SUPORTE = { "x-facin-suporte": SUPORTE };

function setup(envExtra: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  let consultas = 0;
  const contado = {
    ...db,
    all: (sql: string, p?: unknown[]) => { consultas++; return db.all(sql, p); },
    get: (sql: string, p?: unknown[]) => { consultas++; return db.get(sql, p); },
    run: (sql: string, p?: unknown[]) => { consultas++; return db.run(sql, p); },
    batch: (stmts: Array<{ sql: string; params?: unknown[] }>) => { consultas++; return db.batch!(stmts); },
  };
  const app = createApp();
  const env = { DB: contado as never, FACIN_SUPORTE_TOKEN: SUPORTE, ...envExtra };
  const req = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, env);
    return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> };
  };
  return { req, sqlite, consultas: () => consultas, zerar: () => { consultas = 0; } };
}

type Req = ReturnType<typeof setup>["req"];

let n = 0;
async function criarEmpresa(req: Req, nome: string) {
  const i = ++n;
  const email = `r3dona${i}@encanador.com`;
  const r = await req("POST", "/api/auth/cadastro", { email, senha: "senha123", nome_empresa: nome }, { "cf-connecting-ip": `192.0.2.${i % 250}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const tenant = r.body.tenant as string;
  return { tenant, email, token: r.body.token as string, auth: { authorization: `Bearer ${r.body.token}`, "x-facin-tenant": tenant } };
}

async function tipoDe(req: Req, tenant: string): Promise<number> {
  return (await req("GET", `/api/public/tipos-servico?tenant=${tenant}`)).body.tipos[0].id as number;
}

function pedido(tipo: number, extra: Record<string, unknown> = {}) {
  return {
    nome: "Cliente R3", telefone: "(81) 98888-1234", tipo_servico_id: tipo,
    endereco: "Rua das Flores, 100", descricao_problema: "Vazamento embaixo da pia", ...extra,
  };
}

function googleFalso(t: { after: (fn: () => void) => void }, claims: () => Record<string, string>) {
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    return new Response(JSON.stringify({
      aud: "cliente.apps.googleusercontent.com", iss: "https://accounts.google.com",
      email_verified: "true", exp: String(Math.floor(Date.now() / 1000) + 3600), name: "Pessoa", ...claims(),
    }), { status: 200 });
  }) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  return () => chamadas;
}

test("R3 §1: id do Google plantado na conta da vítima não entra com o Google do atacante", async (t) => {
  googleFalso(t, () => ({ sub: "sub-do-atacante", email: "atacante@mal.com" }));
  const { req, sqlite } = setup({ GOOGLE_CLIENT_ID: "cliente.apps.googleusercontent.com" });
  const vitima = await criarEmpresa(req, "Hidro Plantada");
  // O código antigo gravava o sub de um token sem assinatura em qualquer conta.
  sqlite.prepare("UPDATE tenant_contas SET google_sub = 'sub-do-atacante' WHERE email = ?").run(vitima.email);
  const r = await req("POST", "/api/auth/google", { id_token: "token-verdadeiro-do-atacante" });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.token, undefined);
});

test("R3 §2: PIN novo tem 6 a 8 dígitos; PIN antigo de 4 ainda entra", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Pin Novo");
  assert.equal((await req("POST", "/api/owner/setup", { pin: "1234" }, loja.auth)).status, 400);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, loja.auth)).status, 200);
  // Uma empresa antiga com PIN de 4 dígitos continua entrando.
  sqlite.prepare("UPDATE owner_auth SET pin_hash = ? WHERE tenant_id = ?").run(await hashPin("4321"), loja.tenant);
  assert.equal((await req("POST", "/api/owner/login", { pin: "4321" }, { "x-facin-tenant": loja.tenant })).status, 200);
});

test("R3 §2: trocar o PIN pede o PIN atual ou a senha; token sozinho não troca, e o token antigo cai", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Troca Pin");
  assert.equal((await req("POST", "/api/owner/setup", { pin: "111111" }, loja.auth)).status, 200);
  // Token roubado, sem prova: não troca.
  const semProva = await req("POST", "/api/owner/pin", { pin_novo: "999999" }, loja.auth);
  assert.equal(semProva.status, 400);
  const errado = await req("POST", "/api/owner/pin", { pin_novo: "999999", pin_atual: "222222" }, loja.auth);
  assert.equal(errado.status, 403);
  const curto = await req("POST", "/api/owner/pin", { pin_novo: "9999", pin_atual: "111111" }, loja.auth);
  assert.equal(curto.status, 400);
  const ok = await req("POST", "/api/owner/pin", { pin_novo: "999999", pin_atual: "111111" }, loja.auth);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  // O token antigo parou de valer; o novo vale.
  assert.equal((await req("GET", "/api/owner/resumo", undefined, loja.auth)).status, 401);
  const novo = { authorization: `Bearer ${ok.body.token}`, "x-facin-tenant": loja.tenant };
  assert.equal((await req("GET", "/api/owner/resumo", undefined, novo)).status, 200);
  assert.equal((await req("POST", "/api/owner/login", { pin: "111111" }, { "x-facin-tenant": loja.tenant })).status, 401);
  assert.equal((await req("POST", "/api/owner/login", { pin: "999999" }, { "x-facin-tenant": loja.tenant })).status, 200);
  // Pela senha da conta também troca.
  const pelaSenha = await req("POST", "/api/owner/pin", { pin_novo: "55556666", senha: "senha123" }, novo);
  assert.equal(pelaSenha.status, 200, JSON.stringify(pelaSenha.body));
  assert.equal((await req("POST", "/api/owner/pin", { pin_novo: "123123", senha: "errada!!" }, {
    authorization: `Bearer ${pelaSenha.body.token}`, "x-facin-tenant": loja.tenant,
  })).status, 403);
});

test("R3 §3: primeiro PIN do piloto só com o segredo do suporte", async () => {
  const { req } = setup();
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" })).status, 404);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, { "x-facin-suporte": "chute-qualquer-123456" })).status, 404);
  assert.equal((await req("POST", "/api/owner/setup", { pin: "123456" }, COM_SUPORTE)).status, 200);
  // Sem o segredo configurado no Worker, nem com header.
  const semSegredo = setup({ FACIN_SUPORTE_TOKEN: "" });
  assert.equal((await semSegredo.req("POST", "/api/owner/setup", { pin: "123456" }, COM_SUPORTE)).status, 404);
});

test("R3 §4: erro de formulário não gasta o limite público; consulta conta por loja", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Formulario");
  const tipo = await tipoDe(req, loja.tenant);
  const ip = { "cf-connecting-ip": "198.18.1.1" };
  const invalidos = Array.from({ length: 30 }, () =>
    req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo, { endereco: "Rua" }), ip));
  const validos = Array.from({ length: 30 }, (_, i) =>
    req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo, { telefone: `(81) 97111-00${String(i).padStart(2, "0")}` }), ip));
  const todos = await Promise.all([...invalidos, ...validos]);
  assert.equal(todos.slice(0, 30).filter((r) => r.status === 400).length, 30);
  assert.equal(todos.slice(30).filter((r) => r.status === 201).length, 30, "pedidos certos barrados por erros de formulário");
  assert.equal((await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo), ip)).status, 429);

  // Bloqueado na consulta de uma loja, o mesmo IP segue consultando outra.
  const outra = await criarEmpresa(req, "Hidro Outra Loja");
  const ipC = { "cf-connecting-ip": "198.18.1.2" };
  for (let i = 0; i < 21; i++) {
    await req("GET", `/api/public/solicitacoes/SOL-${i + 1}-ABCDEF?telefone=81911112222&tenant=${loja.tenant}`, undefined, ipC);
  }
  assert.equal((await req("GET", `/api/public/solicitacoes/SOL-1-ABCDEF?telefone=81911112222&tenant=${loja.tenant}`, undefined, ipC)).status, 429);
  assert.equal((await req("GET", `/api/public/solicitacoes/SOL-1-ABCDEF?telefone=81911112222&tenant=${outra.tenant}`, undefined, ipC)).status, 404);
});

test("R3 §5: código com sufixo aleatório; sabendo o telefone e o próprio código, não se acha o do vizinho", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Codigo");
  const tipo = await tipoDe(req, loja.tenant);
  const telVitima = "(81) 96666-1111";
  const vitima = await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo, { telefone: telVitima }));
  assert.equal(vitima.status, 201);
  assert.match(vitima.body.identifier, /^SOL-\d+-[0-9A-HJKMNP-TV-Z]{6}$/);
  const atacante = await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo, { telefone: "(81) 95555-2222" }));
  const [, numAtacante, sufixoAtacante] = String(atacante.body.identifier).split("-");
  const numVitima = Number(numAtacante) - 1;
  const palpites = [
    `SOL-${numVitima}`, `SOL-${numVitima}-${sufixoAtacante}`, `SOL-${numVitima}-000000`, `SOL-${numVitima}-AAAAAA`,
  ];
  for (const codigo of palpites) {
    const ip = { "cf-connecting-ip": `198.18.2.${palpites.indexOf(codigo) + 1}` };
    const ver = await req("GET", `/api/public/solicitacoes/${codigo}?telefone=${encodeURIComponent(telVitima)}&tenant=${loja.tenant}`, undefined, ip);
    assert.notEqual(ver.status, 200, codigo);
    const cancelar = await req("POST", `/api/public/solicitacoes/${codigo}/cancelar?tenant=${loja.tenant}`, { telefone: telVitima }, ip);
    assert.notEqual(cancelar.status, 200, codigo);
  }
  const status = sqlite.prepare("SELECT status FROM solicitacoes WHERE identifier = ?").get(vitima.body.identifier) as { status: string };
  assert.equal(status.status, "solicitada");
  // O dono da vítima, com o código certo, consulta (minúsculas e O/0 trocados também valem).
  const certo = String(vitima.body.identifier).toLowerCase();
  assert.equal((await req("GET", `/api/public/solicitacoes/${certo}?telefone=${encodeURIComponent(telVitima)}&tenant=${loja.tenant}`)).status, 200);
});

test("R3 §5: código antigo (SOL-N) não abre nada na página pública; o dono ainda vê no painel", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Antigo");
  const tipo = await tipoDe(req, loja.tenant);
  const cliente = sqlite.prepare("INSERT INTO clientes (tenant_id, name, phone) VALUES (?, 'Antigo', '81944443333')").run(loja.tenant);
  sqlite.prepare("INSERT INTO solicitacoes (tenant_id, identifier, cliente_id, tipo_servico_id, endereco, descricao_problema, status) VALUES (?, 'SOL-7', ?, ?, 'Rua X, 1', 'Pia pingando', 'solicitada')")
    .run(loja.tenant, cliente.lastInsertRowid, tipo);
  const ver = await req("GET", `/api/public/solicitacoes/SOL-7?telefone=81944443333&tenant=${loja.tenant}`);
  assert.equal(ver.status, 400);
  assert.match(String(ver.body.error), /antigo|empresa/i);
  const cancelar = await req("POST", `/api/public/solicitacoes/SOL-7/cancelar?tenant=${loja.tenant}`, { telefone: "81944443333" });
  assert.equal(cancelar.status, 400);
  const painel = await req("GET", "/api/owner/solicitacoes", undefined, loja.auth);
  assert.ok(painel.body.solicitacoes.some((s: { identifier: string }) => s.identifier === "SOL-7"));
});

test("R3 §6: o endereço antigo responde 404 nas rotas públicas e não cria nada", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Mudou");
  const tipo = await tipoDe(req, loja.tenant);
  assert.equal((await req("POST", "/api/auth/slug", { slug: "hidro-mudou-nova" }, loja.auth)).status, 200);
  assert.equal((await req("GET", `/api/public/loja?tenant=${loja.tenant}`)).status, 404);
  assert.equal((await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo))).status, 404);
  const linhas = sqlite.prepare("SELECT COUNT(*) as n FROM solicitacoes WHERE tenant_id = ?").get(loja.tenant) as { n: number };
  assert.equal(linhas.n, 0);
});

test("R3 §7: dois cadastros simultâneos com o mesmo e-mail: um entra, o outro 409, sem empresa solta", async () => {
  const { req, sqlite } = setup();
  const [a, b] = await Promise.all([
    req("POST", "/api/auth/cadastro", { email: "dupla@x.com", senha: "senha123", nome_empresa: "Dupla Um" }, { "cf-connecting-ip": "192.0.2.201" }),
    req("POST", "/api/auth/cadastro", { email: "dupla@x.com", senha: "senha123", nome_empresa: "Dupla Dois" }, { "cf-connecting-ip": "192.0.2.202" }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const tenants = sqlite.prepare("SELECT COUNT(*) as n FROM tenants WHERE tenant_id IN ('dupla-um', 'dupla-dois')").get() as { n: number };
  assert.equal(tenants.n, 1, "o cadastro que perdeu deixou uma empresa solta");

  // Mesmo nome, e-mails diferentes, ao mesmo tempo: os dois entram, cada um no seu endereço.
  const [c, d] = await Promise.all([
    req("POST", "/api/auth/cadastro", { email: "c@x.com", senha: "senha123", nome_empresa: "Mesmo Nome" }, { "cf-connecting-ip": "192.0.2.203" }),
    req("POST", "/api/auth/cadastro", { email: "d@x.com", senha: "senha123", nome_empresa: "Mesmo Nome" }, { "cf-connecting-ip": "192.0.2.204" }),
  ]);
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.notEqual(c.body.tenant, d.body.tenant);
});

test("R3 §8 N2: cadastro e troca de endereço fazem poucas consultas ao D1", async () => {
  const { req, consultas, zerar } = setup();
  for (let i = 0; i < 5; i++) await criarEmpresa(req, "Encanador Silva");
  zerar();
  const sexta = await criarEmpresa(req, "Encanador Silva");
  const noCadastro = consultas();
  assert.ok(noCadastro <= 20, `cadastro fez ${noCadastro} consultas`);
  zerar();
  assert.equal((await req("POST", "/api/auth/slug", { slug: "silva-encanamentos" }, sexta.auth)).status, 200);
  assert.ok(consultas() <= 20, `troca fez ${consultas()} consultas`);
});

test("R3 §8 N3: o login com Google tem limite por IP antes de chamar o Google", async (t) => {
  const chamadas = googleFalso(t, () => ({ sub: "sub-qualquer", email: "qualquer@x.com" }));
  const { req } = setup({ GOOGLE_CLIENT_ID: "cliente.apps.googleusercontent.com" });
  const ip = { "cf-connecting-ip": "198.18.3.1" };
  const respostas = [];
  for (let i = 0; i < 25; i++) respostas.push(await req("POST", "/api/auth/google", { id_token: "lixo" }, ip));
  assert.ok(chamadas() <= 20, `${chamadas()} chamadas ao Google`);
  assert.equal(respostas[24].status, 429);
});

test("R3 §8 N5: falha interna na troca de endereço não vira 'endereço em uso'", async () => {
  const { req, sqlite } = setup();
  const loja = await criarEmpresa(req, "Hidro Falha");
  sqlite.exec("CREATE TRIGGER falha_r3 BEFORE UPDATE OF tenant_id ON clientes BEGIN SELECT RAISE(ABORT, 'falha'); END;");
  sqlite.prepare("INSERT INTO clientes (tenant_id, name, phone) VALUES (?, 'X', '81900001111')").run(loja.tenant);
  const r = await req("POST", "/api/auth/slug", { slug: "hidro-falha-2" }, loja.auth);
  assert.equal(r.status, 500);
  assert.doesNotMatch(String(r.body.error), /em uso/);
});

test("R3 §8 N6: thelinkpays ligado e fora do ar: a troca de endereço espera (503)", async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}", { status: 503 })) as typeof fetch;
  t.after(() => { globalThis.fetch = original; });
  const { req, sqlite } = setup({ THELINKPAYS_SECRET: "tlp_sk_r3_fora", THELINKPAYS_URL: "https://thelinkpays.test" });
  const loja = await criarEmpresa(req, "Hidro Sem Tlp");
  const r = await req("POST", "/api/auth/slug", { slug: "hidro-sem-tlp-2" }, loja.auth);
  assert.equal(r.status, 503, JSON.stringify(r.body));
  const t2 = sqlite.prepare("SELECT slug_trocado_em FROM tenants WHERE tenant_id = ?").get(loja.tenant) as { slug_trocado_em: string };
  assert.equal(t2.slug_trocado_em, "");
});

test("R3 §8 N7/N8: ?tenant= com maiúsculas abre a loja certa; telefone com +55 vale", async () => {
  const { req } = setup();
  const loja = await criarEmpresa(req, "Hidro Caixa");
  const vitrine = await req("GET", `/api/public/loja?tenant=${loja.tenant.toUpperCase()}`);
  assert.equal(vitrine.status, 200);
  assert.equal(vitrine.body.tenant, loja.tenant);
  const tipo = await tipoDe(req, loja.tenant);
  const p = await req("POST", `/api/public/solicitacoes?tenant=${loja.tenant}`, pedido(tipo, { telefone: "+55 81 97777-3333" }));
  assert.equal(p.status, 201, JSON.stringify(p.body));
  const ver = await req("GET", `/api/public/solicitacoes/${p.body.identifier}?telefone=%2B5581977773333&tenant=${loja.tenant}`);
  assert.equal(ver.status, 200, JSON.stringify(ver.body));
  assert.equal((await req("GET", `/api/public/solicitacoes/${p.body.identifier}?telefone=81977773333&tenant=${loja.tenant}`)).status, 200);
});

test("R3 §8 N9: a rota do suporte tem limite de tentativas por IP", async () => {
  const { req } = setup();
  const ip = { "cf-connecting-ip": "198.18.4.1" };
  const respostas = [];
  for (let i = 0; i < 21; i++) {
    respostas.push(await req("POST", "/api/suporte/plano", { tenant: "x", plano: "pago" }, { ...ip, "x-facin-suporte": `chute-${i}-aaaaaaaaaaaa` }));
  }
  assert.equal(respostas[0].status, 401);
  assert.equal(respostas[20].status, 429);
});
