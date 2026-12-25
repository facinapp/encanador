# Segurança

## Como avisar de uma falha

Não abra issue pública. Use o [aviso privado de vulnerabilidade](https://github.com/facinapp/encanador/security/advisories/new) deste repositório. Diga o que achou, como reproduzir e o que um atacante ganha com isso.

## O que este app guarda

Worker na Cloudflare com D1 (`db-encanador`). Cada empresa é um `tenant_id`; guarda clientes (nome, telefone, endereço da casa), pedidos de serviço, orçamentos, visitas e o Pix da empresa. O plano pago é vendido no thelinkpays.

Está no escopo: qualquer coisa que deixe uma empresa ler ou mudar dados de outra, que mostre dado de cliente numa rota pública, que dê acesso ao painel sem o token da própria empresa, que fure o limite de tentativas, ou que marque o plano pago sem o thelinkpays ou o suporte.

O que o app garante hoje está na seção "Segurança" do README.
