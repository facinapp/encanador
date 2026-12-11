/** Menu Mais: todos os módulos com nome próprio. */
import { Card, ScreenTitle } from "./ui";
import type { Tela } from "./nav";

const MODULOS: Array<{ id: Tela; nome: string; descricao: string }> = [
  { id: "hoje", nome: "Hoje", descricao: "Visitas do dia, lembretes e retorno" },
  { id: "solicitacoes", nome: "Solicitações", descricao: "Pedidos de serviço do início ao fim" },
  { id: "orcamentos", nome: "Orçamentos", descricao: "Valores enviados e respostas" },
  { id: "visitas", nome: "Visitas", descricao: "Agenda técnica e de execução" },
  { id: "tipos", nome: "Tipos de serviço", descricao: "Hidráulica e elétrica na página pública" },
  { id: "prestadores", nome: "Prestadores", descricao: "Técnicos que fazem as visitas" },
  { id: "clientes", nome: "Clientes", descricao: "Cadastro e histórico" },
  { id: "caixa", nome: "Caixa", descricao: "Entradas do dia" },
  { id: "mensagens", nome: "Mensagens", descricao: "Avisos manuais no WhatsApp" },
  { id: "ajustes", nome: "Ajustes", descricao: "Empresa, expediente e sinal" },
  { id: "plano", nome: "Plano e uso", descricao: "Orçamentos do mês e o que o plano pago libera" },
];

export function MaisView({ onNavigate }: { onNavigate: (tela: Tela) => void }) {
  return (
    <div class="screen">
      <ScreenTitle title="Mais" subtitle="Todos os módulos do painel." />
      <nav aria-label="Todos os módulos" class="mais-grid">
        {MODULOS.map((m) => (
          <Card key={m.id} as="button" onClick={() => onNavigate(m.id)}>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 17 }}>{m.nome}</p>
            <p class="muted-sm" style={{ margin: "4px 0 0" }}>{m.descricao}</p>
          </Card>
        ))}
      </nav>
    </div>
  );
}
