/**
 * Ponto único de configuração do plano (teto, carência, preços).
 *
 * Teto e preços são PROPOSTA até a decisão do Tales: o painel mostra os
 * valores como "em estudo" e nenhuma cobrança é feita pelo produto.
 *
 * Métrica (radar de mercado 2026): orçamentos por mês. Para nunca contar
 * na criação, o orçamento conta quando é concluído, isto é, enviado ao
 * cliente. Rascunho não conta; reenviar o mesmo orçamento não conta de novo.
 */

export const PLANO_CONFIG = {
  metrica: {
    chave: "orcamentos_enviados",
    nome: "orçamentos enviados",
    nomeSingular: "orçamento enviado",
  },
  gratis: {
    tetoMensal: 10,
    usuariosPainel: 1,
  },
  avisoEmFracao: 0.8,
  carenciaHoras: 72,
  fusoHorario: "America/Sao_Paulo",
  recursosPagos: [
    "Orçamentos sem limite no mês",
    "Página pública sem a marca facin.app",
    "Mais usuários no painel para ajudantes e técnicos",
  ],
  addons: [
    { chave: "usuario_extra", nome: "Usuário extra no painel" },
  ],
  precosProposta: {
    mensal: 29.9,
    mensalNoAnual: 23.9,
    equipeMensal: 69.9,
    equipeTecnicos: 4,
    usuarioExtraMensal: 9.9,
    mesAvulso: 39.9,
  },
  marcaAtribuicao: "Orçamento pedido pelo facin.app",
} as const;

export type Plano = "gratis" | "pago";
