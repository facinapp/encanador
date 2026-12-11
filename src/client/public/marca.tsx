/** Marca facin.app nas páginas públicas: aparece no grátis, some no pago. */

export const ATRIBUICAO_PADRAO = "Orçamento pedido pelo facin.app";

export function MarcaTopo({ visivel, size = 24 }: { visivel: boolean; size?: number }) {
  if (!visivel) return null;
  return <p style={{ margin: 0, fontWeight: 700, fontSize: size, color: "#12663D" }}>facin</p>;
}

export function MarcaRodape({ visivel, texto }: { visivel: boolean; texto?: string }) {
  if (!visivel) return null;
  return (
    <p class="marca-facin-rodape" data-marca-facin>
      <a href="https://facin.app" target="_blank" rel="noopener">{texto || ATRIBUICAO_PADRAO}</a>
    </p>
  );
}
