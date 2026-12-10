/** Pílulas de status das solicitações e orçamentos. */

export function statusPill(status: string): {
  bg: string; color: string; border?: string; label: string;
} {
  switch (status) {
    case "solicitada": return { bg: "#FBF0D9", color: "#78440A", border: "#D6A146", label: "Solicitada" };
    case "orcamento_enviado": return { bg: "#FBF0D9", color: "#78440A", border: "#D6A146", label: "Orçamento enviado" };
    case "aprovada": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Aprovada" };
    case "visita_agendada": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Visita agendada" };
    case "concluida": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Concluída" };
    case "cancelada": return { bg: "#FBE6E4", color: "#8B1D1D", border: "#C8524B", label: "Cancelada" };
    case "recusada": return { bg: "#FBE6E4", color: "#8B1D1D", border: "#C8524B", label: "Recusada" };
    case "rascunho": return { bg: "#E7E2D7", color: "#4A4640", label: "Rascunho" };
    case "enviado": return { bg: "#FBF0D9", color: "#78440A", border: "#D6A146", label: "Enviado" };
    case "aprovado": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Aprovado" };
    case "recusado": return { bg: "#FBE6E4", color: "#8B1D1D", border: "#C8524B", label: "Recusado" };
    case "agendada": return { bg: "#E3F1EA", color: "#0D4F2F", label: "Agendada" };
    default: return { bg: "#E7E2D7", color: "#4A4640", label: status };
  }
}

export function hojeISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export const DIAS_CURTOS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
