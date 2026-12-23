# ID Comanda 🍢

Aplicativo web responsivo para pequenas espetarias, com salão, comandas, cozinha, cardápio, caixa, equipe e plataforma de administração. Interface PT-BR, tema claro/escuro, vidro discreto, contadores e gráficos inspirados nas preferências de design do Cérebro Mota.

## Apresentação comercial
O site estático (Vercel) roda uma demonstração **isolada neste navegador**, com produtos, preços e movimentações fictícios. Você pode abrir uma mesa, lançar espetinhos e jantinha (arroz, vinagrete, farofa e carne), adicionar bebidas, avançar itens na cozinha, receber pagamentos parciais e fechar a comanda. O painel Super Admin também é demonstrável. Não use a demonstração para dados de clientes ou vendas reais.

## Produção (servidor próprio / Coolify)
O aplicativo completo usa Node.js 22.13+ com SQLite persistente e um servidor HTTP. Não precisa de Neon, mas precisa de uma máquina/volume persistente e HTTPS. Não hospede o SQLite na função serverless da Vercel. Cada estabelecimento tem registros isolados por usuário, perfil e sessão. As operações são validadas no servidor e transacionais, com proteção contra edições concorrentes.

1. Configure `.env` com `ROOT_EMAIL` e uma senha única de no mínimo 12 caracteres (`.env.example` contém somente exemplos). Nunca publique credenciais.
2. Execute `docker compose up -d --build`. O compose expõe a porta 3000 apenas no loopback; configure o proxy HTTPS (em Coolify use Dockerfile, porta interna 3000, volume persistente em /data e variáveis acima).
3. Configure `PUBLIC_ORIGIN` com a URL HTTPS exata se o proxy alterar o Host; deixe `SECURE_COOKIE=true`. Apenas em testes locais use `SECURE_COOKIE=false` e URL http://localhost:3000.
4. Entre como Super Admin; crie o estabelecimento com nome/e-mail do responsável e uma senha inicial forte que deverá ser trocada pelo responsável em Configurações. O sistema não envia e-mails automaticamente.
5. Entre em suporte quando necessário. A entrada, saída e ações operacionais do suporte são registradas no histórico interno. A autenticação possui validade de 12h; não há expiração adicional do modo suporte.
6. Cadastre preço real, mesas e equipe; teste em ambiente isolado antes de lançar operações reais. Faça backups consistentes do SQLite com ferramenta de backup SQLite ou snapshot com serviço parado (incluindo WAL se aplicável), guarde cópia externa criptografada e teste restauração.
7. Um único servidor/instância deve acessar o SQLite local. Não use múltiplas réplicas com volumes independentes. Para volumes maiores, avalie PostgreSQL.
8. Manter HTTPS, política de privacidade, controle de acesso e monitoramento. Configurar backups e proxy antes de operar em produção.

## Fluxos
- **Salão**: mesa livre → abrir → inserir nome opcional → lançar produtos com quantidade/observação. Preço congelado no lançamento; alteração de catálogo não muda contas abertas.
- **Cozinha**: recebido → em preparo → pronto → entregue. Cancelamento pelo administrador com motivo.
- **Cliente**: link aleatório por comanda; consulta apenas a conta aberta, sem nome do cliente ou acesso a outras contas. Link expira quando a comanda fecha. Na demonstração, consulta só funciona onde os dados locais existem.
- **Caixa**: abrir com saldo físico; registrar Pix/cartão/dinheiro (manualmente), permitir pagamentos parciais, separar saldo em espécie, suprimento/sangria com motivo, conferir fechamento. Comanda fecha apenas com saldo zero e itens entregues/cancelados.
- **Plataforma**: criar estabelecimento e usuário proprietário, suspender/reativar, entrar em suporte; equipe com perfis administrador, atendente, cozinha e caixa.
- **Relatórios**: valores registrados, gráfico diário de recebimentos de sete dias, ticket médio de comandas fechadas e itens mais vendidos; histórico de ações.
- Não processa Pix/cartão ou NF-e, não integra iFood/WhatsApp, não envia mensagens automáticas, não realiza estorno bancário. Pagamentos são lançamentos manuais confirmados pelo atendente. Não há exclusão de histórico financeiro.

## Testes
`npm test` (sem dependências externas). Para rodar local com servidor: `ROOT_EMAIL=admin@example.com ROOT_PASSWORD='uma-senha-local-segura' SECURE_COOKIE=false npm start`. Use banco de teste separado.
