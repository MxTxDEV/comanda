# ID Eats

Sistema de comandas para espetarias: salão, cozinha, caixa, cardápio, relatórios, equipe e painel do Super Admin. O cliente acompanha a própria conta pelo celular, com um link que chega no WhatsApp.

## Link do cliente no WhatsApp

1. Ao abrir a comanda, o garçom informa o WhatsApp do cliente (opcional).
2. O sistema envia a mensagem pelo número da loja, com o link da comanda.
3. O cliente vê itens, etapa de cada pedido, total e quanto falta pagar. A tela muda sozinha.
4. Quando a comanda é fechada ou descartada, o link para de funcionar na hora.

Detalhes que valem saber:

- A página do cliente nunca mostra nome, telefone, observações ou quem atendeu.
- Se o número for trocado, o link antigo morre e um novo é enviado. Quem recebeu por engano não vê a conta.
- Falhas passageiras são reenviadas sozinhas (5 s, 20 s, 1 min, 3 min). Número sem WhatsApp aparece como aviso na comanda.
- Cada loja conecta o próprio número em **Ajustes > WhatsApp**, por QR code. O texto da mensagem também muda ali.
- Sem a Evolution API configurada, o botão **Enviar** abre o WhatsApp do aparelho com a mensagem pronta.

## Colocar no ar (Coolify)

Node.js 22.13+ e PostgreSQL 14+ (testado no 16). Não há pacotes npm para instalar.

1. No mesmo projeto e servidor, crie um recurso **PostgreSQL** e inicie. Copie a **Postgres URL (internal)**.
2. Crie a aplicação pelo `Dockerfile`, porta interna `3000`.
3. Preencha as variáveis:

| Variável | Valor |
| --- | --- |
| `DATABASE_URL` | A URL interna copiada do banco. Para banco externo, use `?sslmode=verify-full` com certificado confiável e hostname correto; `require` só cifra sem verificar identidade. Não exponha o PostgreSQL interno à internet. |
| `ROOT_EMAIL`, `ROOT_PASSWORD` | Primeiro acesso do Super Admin. Senha de 12 caracteres ou mais. Só valem quando o banco está vazio. |
| `PUBLIC_ORIGIN` | Obrigatório em produção: origem HTTPS exata (sem caminho, fragmento ou parâmetros). Vai no link do cliente. |
| `SECURE_COOKIE` | `true` (use `false` só em teste local). |
| `TRUST_PROXY_IPS` | IP(s) exato(s) do proxy reverso, separados por vírgula, se conhecido(s). Sem eles, o sistema ignora X-Forwarded-For. Configure o proxy para acrescentar o IP real e não permita acesso direto à porta da app. |
| `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` | Servidor da Evolution API v2. Um servidor atende todas as lojas. |

4. Ative o backup agendado no recurso do PostgreSQL.
5. Entre como Super Admin, crie o estabelecimento e entregue a senha inicial ao responsável.
6. Conecte o WhatsApp da loja em Ajustes, cadastre preços, mesas e equipe.

As tabelas são criadas sozinhas, no schema `comanda`. Use uma única instância da aplicação: os avisos em tempo real ficam no processo.

### Vindo da versão com SQLite

Mantenha o volume antigo montado em `/data` no primeiro deploy. Se o PostgreSQL estiver vazio, o sistema importa lojas, usuários, senhas e comandas, e registra isso no log. O arquivo antigo não é alterado. Depois de conferir, o volume pode ser retirado. Para outro caminho, use `SQLITE_PATH`.

## Como funciona

- **Salão**: comandas abertas primeiro, mesas livres embaixo. O pedido é montado e lançado de uma vez.
- **Etapas**: recebido, em preparo, pronto, entregue. Produto marcado para não passar pela cozinha (bebidas) já entra pronto para entregar.
- **Perfis**: garçom abre, lança e entrega; cozinha controla o preparo; caixa recebe e fecha; garçom e caixa também abrem e despacham delivery; administrador faz tudo, inclusive cancelar item, pagamento e pedido de delivery, sempre com motivo.
- **Super Admin**: cria e suspende estabelecimentos, entra como suporte e cadastra outros Super Admins.
- **Delivery**: menu próprio, com quadro por etapa (na cozinha, pronto para sair, na rua, falta receber). O pedido leva nome, WhatsApp, endereço, taxa e como o cliente vai pagar (com troco). A cozinha recebe os itens como qualquer comanda, sem ver endereço nem telefone. Na saída, escolhe-se o entregador e dá para imprimir a via de entrega com o endereço. Entregue e já pago, o pedido se encerra sozinho; senão, fica em "falta receber" até o caixa registrar. O cliente acompanha a etapa pelo link do WhatsApp, que tem texto próprio em Ajustes. Bairros com taxa e entregadores ficam nas abas do Delivery (só o administrador mexe). Só o administrador cancela um pedido, com motivo. Pedido encerrado guarda só o bairro para a equipe e para o arquivo; o endereço completo fica visível só para o administrador nas últimas fechadas.
- **Pedido pelo link**: na página do link, o cliente vê o cardápio com fotos, opções e preços, monta o pedido e envia. Por padrão, o pedido aparece na comanda para a equipe aceitar ou recusar (com aviso no salão e no delivery e um toque de som); aceito, vai para a cozinha e entra na conta, com o preço da hora do pedido. Em **Ajustes > WhatsApp** dá para deixar entrar direto na cozinha ou desligar (aí o cliente só vê o cardápio). Limites: 20 itens por envio, 5 pedidos esperando por comanda e um teto de envios por link e por endereço. Delivery que já saiu não recebe mais pedido pelo link.
- **Opções do produto**: um produto pode ter opções com preço próprio, como Cerveja lata com Brahma, Skol e Heineken, ou tamanhos (lata, long neck, 600 ml). No pedido, o garçom toca no produto e escolhe a opção; a conta mostra "Cerveja lata Heineken". Opção marcada como acabou some da escolha. A categoria é escolhida em botões com as que já existem, ou criada ali mesmo.
- **Fotos**: cada produto pode ter foto, tirada na hora ou da galeria. Ela é cortada e reduzida no aparelho e fica no PostgreSQL, junto do backup. Sem foto, aparece o emoji.
- **Caixa**: pagamentos parciais, divisão da conta por qualquer número de pessoas, troco, suprimento, sangria e conferência no fechamento.
- **Relatórios (BI)**: movimento comparado com o período anterior, candle do ticket, bolhas do cardápio, mapa de calor, pagamentos, categorias, atendentes, tempo de cozinha, mesas, cancelamentos e delivery (pedidos, taxas, tempo até a entrega, bairros e entregadores). Todo delivery aparece como um lugar só em "Mesas que mais vendem", e não entra no tempo de mesa. Atendente e tempo de cozinha contam a partir desta versão.
- **Preço**: fica congelado no lançamento. Mudar o cardápio não altera contas abertas.
- O sistema não processa Pix ou cartão, não emite nota fiscal e não faz estorno bancário.

## Código

- `public/core.mjs`: regras do negócio, iguais no servidor e na demonstração.
- `server.mjs`: rotas, sessões e permissões. `lib/db.mjs`: tabelas e gravação. `lib/postgres.mjs`: conexão com o PostgreSQL. `lib/live.mjs`: avisos em tempo real. `lib/whatsapp.mjs`: Evolution API e fila de envio.
- `public/views.mjs`, `public/app.mjs`, `public/ui.mjs`, `public/guest.mjs`: telas do sistema e do cliente. `public/bi.mjs`: cálculos dos relatórios. `public/charts.mjs`: gráficos em SVG.

`npm test` roda os testes. Os do servidor precisam de um PostgreSQL em `TEST_DATABASE_URL` (o usuário precisa poder criar bancos; cada teste cria e apaga o seu). Sem ela, são pulados.

Para rodar local:

```
DATABASE_URL=postgres://postgres:senha@localhost:5432/comanda ROOT_EMAIL=admin@example.com ROOT_PASSWORD='uma-senha-local-segura' SECURE_COOKIE=false PUBLIC_ORIGIN=http://localhost:3000 npm start
```

## Demonstração

O site estático (Vercel) publica só a pasta `public` e roda com dados fictícios guardados no navegador. Não use para dados reais. A fonte Fira Sans segue a licença OFL (`public/fira-OFL.txt`).


## Checklist de segurança para produção

- `PUBLIC_ORIGIN` HTTPS, cookie seguro, proxy restrito e `TRUST_PROXY_IPS` validado. Nunca configurar `SECURE_COOKIE=false` em produção.
- Fotos enviadas só pelo administrador; leitura limitada ao estabelecimento autenticado ou às fotos da comanda/cardápio associado a link ativo. O backend confere limite e assinatura do formato, não realiza análise completa do conteúdo, metadados ou decodificação. Não subir documentos/fotos pessoais no cardápio.
- Redigir logs do proxy para ocultar tokens de URLs de comandas e imagens. Não armazenar segredos, credenciais, telefone ou conteúdo das mensagens em logs de erros.
- Limites de tentativas ficam no processo; a aplicação deve permanecer com uma instância e ser protegida adicionalmente pelo proxy/WAF. MFA para Super Admin, recuperação segura e monitoramento/alertas centralizados ainda são pendências.
- O banco deve ser privado e usar conta dedicada, backup e restauração testada. Revisar imagem Node/PostgreSQL e escanear vulnerabilidades no CI. Testar nova versão contra PostgreSQL de homologação e backup antes de publicação.
- Na mudança da chave de repetição, operações antigas sem escopo recebem aviso para reconferir a tela se reapresentadas nas 24 horas seguintes. Não é preciso migrar nem apagar o histórico.
