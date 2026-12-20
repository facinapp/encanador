/**
 * Estrutura do painel Onda 3: um componente por tela, casca em app.tsx,
 * primitivas compartilhadas e módulos listados no menu Mais.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname);
const COMPONENTS = join(ROOT, "components");

const TELAS = [
  "hoje-view.tsx",
  "solicitacoes-view.tsx",
  "orcamentos-view.tsx",
  "visitas-view.tsx",
  "tipos-servico-view.tsx",
  "prestadores-view.tsx",
  "clientes-view.tsx",
  "caixa-view.tsx",
  "mais-view.tsx",
  "login-view.tsx",
  "settings-view.tsx",
  "messages-view.tsx",
  "plano-view.tsx",
  "ui.tsx",
  "nav.ts",
];

test("cada tela e primitiva do painel existe em components/", () => {
  const files = new Set(readdirSync(COMPONENTS));
  for (const name of TELAS) {
    assert.ok(files.has(name), `faltando ${name}`);
  }
});

test("app.tsx é casca de navegação e importa as telas", () => {
  const src = readFileSync(join(ROOT, "app.tsx"), "utf8");
  assert.ok(!src.includes("function Hoje("), "Hoje não deve ser inline em app.tsx");
  assert.ok(!src.includes("function SolicitacoesTab("), "Solicitações não deve ser inline");
  assert.ok(!src.includes("function ClientesTab("), "Clientes não deve ser inline");
  assert.ok(!src.includes("function CaixaTab("), "Caixa não deve ser inline");
  for (const name of [
    "HojeView", "SolicitacoesView", "OrcamentosView", "VisitasView",
    "TiposServicoView", "PrestadoresView", "ClientesView", "CaixaView", "MaisView",
    "PlanoView", "PlanoAviso",
  ]) {
    assert.ok(src.includes(name), `app.tsx deve usar ${name}`);
  }
  assert.ok(src.includes("NAV_PRINCIPAL"), "navegação principal tipada");
  assert.ok(src.includes("Mais"), "menu Mais presente");
});

test("primitivas cobrem cartão, vazio, esqueleto e erro com retry", () => {
  const ui = readFileSync(join(COMPONENTS, "ui.tsx"), "utf8");
  for (const symbol of ["Card", "EmptyState", "Skeleton", "ErrorRetry"]) {
    assert.ok(ui.includes(`export function ${symbol}`), `falta ${symbol}`);
  }
});

test("Mais lista todos os módulos com nome próprio", () => {
  const mais = readFileSync(join(COMPONENTS, "mais-view.tsx"), "utf8");
  for (const nome of [
    "Hoje", "Solicitações", "Orçamentos", "Visitas",
    "Tipos de serviço", "Prestadores", "Clientes", "Caixa", "Mensagens", "Ajustes", "Plano e uso",
  ]) {
    assert.ok(mais.includes(`nome: "${nome}"`), `Mais deve listar ${nome}`);
  }
});

test("login mostra marca, recuperação e caminhos Conta/PIN", () => {
  const login = readFileSync(join(COMPONENTS, "login-view.tsx"), "utf8");
  assert.ok(login.includes("facin"), "marca facin");
  assert.ok(login.includes("Esqueceu a senha?"), "caminho de recuperação visível");
  assert.ok(login.includes("Conta") && login.includes("PIN"), "Conta e PIN claros");
  assert.ok(login.includes("nomeNegocio") || login.includes("/api/public/loja"), "nome do negócio quando houver tenant");
});

test("landing usa imagem real e dados da loja", () => {
  const landing = readFileSync(join(ROOT, "public/landing.tsx"), "utf8");
  assert.ok(landing.includes("hero-servico") || landing.includes("/img/"), "hero com imagem");
  assert.ok(landing.includes("endereco"), "endereço da loja");
  assert.ok(landing.includes("horarios"), "horários da loja");
  assert.ok(existsSync(join(ROOT, "../../public/img/hero-servico.jpg")), "arquivo da imagem no public/");
});

test("telas de módulo tratam vazio, carregando e erro", () => {
  for (const file of [
    "hoje-view.tsx", "solicitacoes-view.tsx", "orcamentos-view.tsx",
    "visitas-view.tsx", "tipos-servico-view.tsx", "prestadores-view.tsx",
    "clientes-view.tsx", "caixa-view.tsx",
  ]) {
    const src = readFileSync(join(COMPONENTS, file), "utf8");
    assert.ok(src.includes("EmptyState"), `${file} precisa de EmptyState`);
    assert.ok(src.includes("Skeleton"), `${file} precisa de Skeleton`);
    assert.ok(src.includes("ErrorRetry"), `${file} precisa de ErrorRetry`);
  }
});

test("marca facin.app nas páginas públicas depende do plano", () => {
  const marca = readFileSync(join(ROOT, "public", "marca.tsx"), "utf8");
  assert.ok(marca.includes("Orçamento pedido pelo facin.app"));
  assert.ok(marca.includes("if (!visivel) return null"), "marca some quando o plano é pago");
  for (const page of ["vitrine.tsx", "agendar.tsx", "landing.tsx"]) {
    const src = readFileSync(join(ROOT, "public", page), "utf8");
    assert.ok(src.includes("MarcaRodape"), `${page} mostra a atribuição no grátis`);
    assert.ok(src.includes("marca_facin"), `${page} lê o plano da empresa`);
    assert.ok(!/>facin<\/p>/.test(src.replace(/\{marca\.visivel && <p[^>]*>facin<\/p>\}/g, "")), `${page} não fixa a marca`);
  }
});

test("Plano e uso não promete cobrança fora da assinatura do thelinkpays", () => {
  const src = readFileSync(join(COMPONENTS, "plano-view.tsx"), "utf8");
  assert.ok(src.includes("Valores em estudo"));
  assert.ok(src.includes("Nada é cobrado por aqui"));
  // A única cobrança é a assinatura no thelinkpays (componente próprio);
  // com ela ligada, os valores em estudo saem da tela.
  assert.ok(src.includes("<AssinarThelinkpays"));
  assert.ok(src.includes("{!tlp?.ligado && (<>"));
  const resto = src.replace(/AssinarThelinkpays|assinar-thelinkpays/g, "");
  assert.ok(!/assine|assinar|checkout|cart[aã]o de cr[eé]dito/i.test(resto));
});
