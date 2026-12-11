/** Telas do painel e itens da navegação principal. */

export type Tela =
  | "hoje"
  | "solicitacoes"
  | "orcamentos"
  | "visitas"
  | "tipos"
  | "prestadores"
  | "clientes"
  | "caixa"
  | "mensagens"
  | "ajustes"
  | "plano"
  | "mais";

export const NAV_PRINCIPAL: Array<{ id: Tela; label: string }> = [
  { id: "hoje", label: "Hoje" },
  { id: "solicitacoes", label: "Pedidos" },
  { id: "clientes", label: "Clientes" },
  { id: "mais", label: "Mais" },
];

export const TITULOS: Record<Tela, string> = {
  hoje: "Hoje",
  solicitacoes: "Solicitações",
  orcamentos: "Orçamentos",
  visitas: "Visitas",
  tipos: "Tipos de serviço",
  prestadores: "Prestadores",
  clientes: "Clientes",
  caixa: "Caixa",
  mensagens: "Mensagens",
  ajustes: "Ajustes",
  plano: "Plano e uso",
  mais: "Mais",
};
