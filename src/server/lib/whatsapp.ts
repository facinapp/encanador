/**
 * Mensagens de WhatsApp — só texto pronto + link wa.me.
 *
 * REGRA PERMANENTE: não há envio automático de WhatsApp. O app nunca
 * envia sozinho: ele monta a mensagem e abre o wa.me no WhatsApp do
 * celular do dono, pelo número da própria empresa, sem custo e sem
 * conta Business. Ver lib/lembretes.ts.
 */
import { digitsOnly, formatISODateBR } from "../../shared/format.ts";

/** Link wa.me com a mensagem já preenchida. */
export function waMeLink(phone: string, message: string): string {
  const digits = digitsOnly(phone);
  const ddi = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${ddi}?text=${encodeURIComponent(message)}`;
}

export interface VisitaMessageOpts {
  shopName: string;
  clientName: string;
  servicoNome: string;
  tecnicoName: string;
  date: string;
  startTime: string;
  endereco: string;
}

/** Confirmação da visita (dono -> cliente). */
export function confirmationMessage(opts: VisitaMessageOpts): string {
  const date = formatISODateBR(opts.date);
  return (
    `Oi, ${opts.clientName}! Aqui é da ${opts.shopName}. ` +
    `Sua visita de ${opts.servicoNome} com ${opts.tecnicoName} está marcada para ${date} às ${opts.startTime} ` +
    `em ${opts.endereco}. Qualquer coisa, responde aqui.`
  );
}

/** Lembrete da visita (dono -> cliente). */
export function reminderMessage(opts: VisitaMessageOpts): string {
  const date = formatISODateBR(opts.date);
  return (
    `Oi, ${opts.clientName}! Lembrando da visita de ${opts.servicoNome} com ${opts.tecnicoName} ` +
    `em ${date}, às ${opts.startTime}, em ${opts.endereco}. Até lá.`
  );
}

/** Mensagem de confirmação da visita, do ponto de vista do dono. */
export function confirmacaoDonoMessage(opts: VisitaMessageOpts): string {
  return confirmationMessage(opts);
}
