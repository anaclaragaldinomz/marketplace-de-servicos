# Marketplace de Serviços

Um "iFood de empregos": prestadores se cadastram com **categoria,
especialidade, região e preço**; o cliente **filtra, escolhe e contrata**;
depois do serviço, **avalia** com nota e comentário.

## Site funcionando (GitHub Pages)

👉 **https://anaclaragaldinomz.github.io/marketplace-de-servicos/**

É só abrir o link: dá para cadastrar, editar, excluir, contratar,
confirmar, concluir e avaliar prestadores por categoria, especialidade
e região.

## A rede de vendas: banco compartilhado no Supabase

Para funcionar como uma **ampla rede de vendas** — todo mundo que abre
o site vendo os **mesmos** prestadores, contratações e avaliações — os
dados ficam num banco Postgres na nuvem, no **Supabase** (gratuito
para começar):

```text
Visitante ──> GitHub Pages (a tela: index.html/app.js)
                    │
                    └──> Supabase (Postgres + API REST)
                           providers · bookings · reviews
```

A tela conversa com o Supabase pela API REST dele, com `fetch` puro,
sem biblioteca nenhuma (`supabase-db.js`). As regras do sistema
(total = preço × quantidade, status sem pular etapa, avaliar só depois
de concluir, prestador com histórico não exclui) são conferidas na
tela **e** no próprio banco (constraints e triggers do
`supabase/schema.sql`).

### Ligar o banco (uma vez só)

1. Crie uma conta gratuita em <https://supabase.com> e um projeto novo
   (escolha uma senha forte para o banco e guarde; a região pode ser a
   mais perto, ex.: São Paulo).
2. No painel do projeto, abra **SQL Editor > New query**, cole o
   conteúdo de [`supabase/schema.sql`](supabase/schema.sql) inteiro e
   clique em **Run**. Isso cria as tabelas `providers`, `bookings` e
   `reviews`, os índices, as regras e as políticas de acesso (RLS).
   Pode rodar de novo sem apagar dados.
3. (Opcional, para demonstrar) Rode também
   [`supabase/seed.sql`](supabase/seed.sql) no SQL Editor: cadastra os
   4 prestadores fictícios de exemplo (com "Exemplo:" no nome), sem
   duplicar se rodar de novo.
4. Pegue os dois valores do projeto em **Project Settings > API**:
   - **Project URL** (ex.: `https://abcdefghijkl.supabase.co`)
   - **anon public** key (a chave pública)
5. Cole os dois no [`config.js`](config.js), nos campos
   `SUPABASE_URL` e `SUPABASE_ANON_KEY`, e copie o arquivo também para
   `public/config.js` (raiz e `public/` são cópias iguais). Ao publicar
   (push na `main`), o site passa a usar o banco compartilhado — o
   rodapé da página mostra "rede compartilhada".

Enquanto o `config.js` estiver com os placeholders, o site usa o modo
local (`localStorage`, dados só no navegador de cada pessoa), como
reserva para demonstrar sem conta nenhuma.

### Avisos honestos da rede (leia antes de divulgar o link)

- **Ainda não há login:** qualquer visitante pode cadastrar, editar e
  excluir prestadores, contratar, mudar status e avaliar — as
  políticas do `schema.sql` liberam isso para o papel `anon`, de
  propósito, para a demonstração funcionar sem contas. Para produção,
  o próximo passo é **login com contas separadas** (cliente e
  prestador), dono em cada registro e RLS que só deixa cada pessoa
  mexer no que é dela.
- **A anon key é pública por design:** ela pode ficar no `config.js`
  do site; quem protege o banco são as políticas de Row Level
  Security. **Nunca** coloque a `service_role` key no site: ela ignora
  o RLS e dá acesso total ao banco.
- **Pagamento pelo site** (Pix ou cartão, comissão de 10%): ver a
  seção "Pagamentos" abaixo. Sem ligar o Mercado Pago, a contratação
  é registrada igual e o site avisa que o pagamento ainda não foi
  ligado — aí combina direto com o prestador, como antes.
- No plano gratuito do Supabase, projeto parado por muito tempo pode
  ser pausado; é só reativar no painel.

## Pagamentos: Pix ou cartão, comissão de 10%

Ao contratar na rede compartilhada, o cliente **paga pelo site**,
com **Pix ou cartão**, numa página segura do **Mercado Pago**
(Checkout Pro). A **comissão da plataforma é de 10%**, já incluída
no total que o cliente paga:

> Serviço de **R$ 100,00** → cliente paga R$ 100,00 ·
> **plataforma fica com R$ 10,00** (10%) · **prestador recebe
> R$ 90,00** (antes da taxa do Mercado Pago).

A divisão é calculada em centavos, com arredondamento para o
centavo mais próximo (meio centavo para cima), e conferida em três
lugares: na tela (`pagamentos.js`), na Edge Function e no próprio
banco (`supabase/pagamentos.sql`, trigger + constraint).

### Como o fluxo funciona

```text
Cliente contrata no site
  -> tela chama a Edge Function criar-cobranca (booking_id)
  -> função confere a contratação no banco, registra a cobrança em
     payments (total, comissão 10%, valor do prestador) e cria a
     preferência no Mercado Pago
  -> cliente é redirecionado para a página de pagamento (Pix/cartão)
  -> Mercado Pago avisa a Edge Function webhook-mercado-pago
  -> webhook consulta o pagamento na API do Mercado Pago e atualiza
     payments + bookings.payment_status (aguardando/pago/recusado…)
  -> aba Contratações mostra o selo "Pago" (ou "Aguardando
     pagamento", com botão para pagar de novo)
```

Nenhuma chave secreta fica no site: a tela só usa a anon key pública
do Supabase. Quem fala com o Mercado Pago é a Edge Function, com o
access token guardado como variável secreta no Supabase.

### Ligar o pagamento (uma vez só)

1. Rode [`supabase/pagamentos.sql`](supabase/pagamentos.sql) no
   **SQL Editor** do Supabase (depois do `schema.sql`). Cria a tabela
   `payments` e o selo `bookings.payment_status`. Pode rodar de novo
   sem apagar dados.
2. Crie sua conta no **Mercado Pago** e, no painel de
   desenvolvedores, crie uma **aplicação** (ex.: "Marketplace de
   Serviços"). Nela você pega o **access token**: primeiro o de
   **teste** (começa com `TEST-`), para testar sem dinheiro de
   verdade; depois o de **produção**, para valer.
3. Instale a CLI do Supabase, faça login e ligue o projeto:
   `supabase link --project-ref <ref-do-projeto>`.
4. Guarde o token como segredo (nunca no GitHub):
   `supabase secrets set MERCADO_PAGO_ACCESS_TOKEN=<access-token>`
5. Publique as duas funções:
   ```bash
   supabase functions deploy criar-cobranca
   supabase functions deploy webhook-mercado-pago --no-verify-jwt
   ```
   (o webhook vai sem verificação de JWT porque quem chama é o
   Mercado Pago, não o navegador; a função confere o pagamento na
   API com o token secreto, e a assinatura se você configurar o
   segredo abaixo.)
6. (Recomendado) No painel do Mercado Pago, em **Webhooks** da
   aplicação, cadastre a URL
   `https://<ref-do-projeto>.supabase.co/functions/v1/webhook-mercado-pago`
   para eventos de **pagamentos**, copie o **segredo da assinatura**
   e guarde: `supabase secrets set MERCADO_PAGO_WEBHOOK_SECRET=<segredo>`.
7. Teste com o token de **teste**: contrate um prestador de exemplo
   no site, pague com um cartão de teste do Mercado Pago e confira
   o selo virar **Pago** na aba Contratações. Só depois troque o
   segredo pelo token de **produção**.

Variáveis das Edge Functions: `SUPABASE_URL` e
`SUPABASE_SERVICE_ROLE_KEY` já vêm prontas no Supabase;
`MERCADO_PAGO_ACCESS_TOKEN` é o segredo que você cria;
`MERCADO_PAGO_WEBHOOK_SECRET` é opcional/recomendado;
`MERCADO_PAGO_SANDBOX=true` faz a função devolver o link de teste;
`SITE_URL` só se o site mudar de endereço.

### Avisos honestos do pagamento

- **Nesta fase o dinheiro cai na conta Mercado Pago da plataforma**
  e o repasse ao prestador é **manual**, registrado em `payments`
  (`provider_amount_cents` é quanto repassar). **Split automático**
  (cada prestador recebendo direto na própria conta) exige que cada
  prestador ligue uma conta de vendedor ao marketplace — é o próximo
  passo, junto com o login.
- O Mercado Pago cobra **taxa por venda** (varia com Pix/cartão e
  prazo de recebimento); ela sai do valor recebido, além da comissão
  de 10% da plataforma. Confira as taxas atuais na sua conta antes
  de divulgar.
- **Teste antes com credenciais de teste.** Token de produção move
  dinheiro de verdade.
- **Nunca** coloque o access token (nem a `service_role` key) no
  site, no `config.js` ou no GitHub. Eles vivem só nas variáveis
  secretas das Edge Functions.
- Sem login, qualquer visitante vê valores/status de pagamento e
  pode gerar cobrança para uma contratação — igual ao resto da rede
  nesta fase. Login com contas separadas continua sendo o próximo
  passo para produção.
- Nos modos local/servidor (sem Supabase) não há pagamento online:
  continua combinado direto com o prestador.


## Rodar local com Node (modo servidor)

Nesta versão os dados ficam num arquivo do computador
(`data/db.json`) e o servidor (`server.js`) valida tudo de novo,
igual a um sistema "de verdade". Ela **não usa nenhuma biblioteca
interna nem de terceiros** — roda em qualquer computador, só com o
Node.js, sem instalar nada além dele.

## Como rodar (2 passos)

Pré-requisito: **Node.js 18 ou mais novo** instalado
(baixe em <https://nodejs.org> — versão LTS).

1. Descompacte o ZIP e abra um terminal dentro da pasta
   `marketplace-de-servicos`.
2. Rode:

   ```bash
   node server.js
   ```

   (ou `npm start`, dá no mesmo)

3. Abra no navegador: <http://localhost:3000>

Para parar o servidor, aperte **Ctrl+C** no terminal.

Não tem `npm install`: o projeto não depende de nenhuma biblioteca de
terceiros. É só Node puro + HTML, CSS e JavaScript puro.

## Para demonstrar (ex.: mostrar para a professora)

Com o **Supabase ligado** e o `supabase/seed.sql` rodado, a rede já
abre populada com os prestadores de exemplo para todo mundo. Sem
Supabase (modo local), a tela também abre com os exemplos, mas só
naquele navegador. No **modo servidor**, o sistema começa **vazio**:
cadastre o primeiro prestador na aba **Sou prestador**, ou, com o
servidor rodando, abra **outro terminal** na mesma pasta e rode:

```bash
node seed.mjs
```

Isso cadastra 4 prestadores fictícios de exemplo (com "Exemplo:" no nome,
para ninguém confundir com gente de verdade). Eles podem ser editados ou
excluídos na aba **Sou prestador**.

## Onde os dados ficam salvos

- **Rede compartilhada (Supabase configurado no `config.js`):** no
  Postgres do Supabase, tabelas `providers`, `bookings`, `reviews` e
  `payments` (cobranças, comissão e status de pagamento). É o mesmo
  dado para todo visitante, em qualquer aparelho.
- **Site publicado sem Supabase (reserva):** no navegador de cada
  pessoa (`localStorage`, chave `marketplace-de-servicos-db-v1`). Na
  primeira visita entram os prestadores de exemplo; depois vale o que
  a pessoa cadastrou/editou/excluiu naquele navegador.
- **Modo servidor (Node local):** em `data/db.json`, criado
  automaticamente na primeira execução. Prestadores, contratações e
  avaliações continuam lá quando você fecha e abre o servidor de novo.
  Para começar do zero, pare o servidor e apague a pasta `data/`
  (essa pasta não vai para o GitHub — está no `.gitignore`).

## Como o sistema é dividido

Pense em três camadas, como três funcionários conversando:

1. **A tela** — arquivos na raiz (para o GitHub Pages) e cópia igual
   na pasta `public/` (para o servidor Node entregar)
   - `index.html` — a estrutura da página (abas, filtros, formulários)
   - `styles.css` — só aparência (cores, espaçamentos)
   - `app.js` — o comportamento: filtros, cartões, contratação, avaliação.
     Ele detecta sozinho, nesta ordem: Supabase configurado no
     `config.js` → rede compartilhada; servidor respondendo em
     `/api/...` → modo servidor; senão → modo local.
   - `config.js` — URL e anon key do Supabase (placeholders = modo local).
   - `supabase-db.js` — a rede compartilhada: as mesmas regras do
     `server.js`, conversando com o Postgres do Supabase via REST.
   - `local-db.js` — o modo local de reserva: as mesmas regras,
     salvando no navegador (`localStorage`) em vez de num banco.
   - `pagamentos.js` — divisão do dinheiro (comissão de 10%) e o
     pedido de cobrança à Edge Function (sem chave secreta).
2. **O servidor** — `server.js`
   Recebe os pedidos da tela ("cadastra esse prestador", "cria essa
   contratação"), valida os dados, calcula o total e manda salvar.
   São as mesmas 7 ações da versão original, agora como endereços:
   - `GET /api/marketplace` — lista prestadores e contratações
   - `POST /api/providers` — cadastra prestador
   - `PUT /api/providers/:id` — edita prestador
   - `DELETE /api/providers/:id` — exclui (só sem histórico)
   - `POST /api/bookings` — contrata (total = preço × quantidade)
   - `PATCH /api/bookings/:id/status` — confirma / conclui / cancela
   - `POST /api/bookings/:id/review` — avalia serviço concluído
3. **O banco de dados** — Postgres no Supabase (rede) ou `data/db.json`
   (servidor local)
   Três tabelas: `providers`, `bookings` e `reviews` — as mesmas três
   da versão original. No Supabase, o desenho delas (colunas, chaves,
   índices, regras e RLS) está em `supabase/schema.sql`.

## O que mudou na adaptação

| Versão que você testou | Esta versão |
|---|---|
| React + TypeScript na tela | HTML + CSS + JavaScript puro |
| Biblioteca interna (`@hatch/space-sdk`) | Node.js puro, zero dependências |
| Banco SQLite via Drizzle | Arquivo `data/db.json` |
| Só rodava dentro da Lume | Roda em qualquer computador / servidor Node |
| — | Site estático no GitHub Pages, com modo local (`localStorage`) |
| — | Rede compartilhada: GitHub Pages + Postgres no Supabase |

A **lógica é a mesma**: mesmos campos, mesmas regras (só avalia depois de
concluir, prestador com histórico não exclui, total calculado no servidor,
preço guardado em centavos para não dar erro de arredondamento).

## Ordem sugerida de leitura (para estudar)

1. `server.js`, trecho "Validação" e "Ações" — quais dados existem e o que
   o sistema sabe fazer com eles.
2. `app.js`, função `filteredProviders` — o filtro com **E**:
   categoria E região E preço máximo E disponibilidade.
3. `app.js`, o resto — um pedaço por aba: Explorar, Contratações,
   Sou prestador. Repare na função `load`: é ela que escolhe entre
   Supabase, servidor e modo local.
4. `supabase/schema.sql` — as tabelas da rede e as regras no banco.
5. `supabase-db.js` e `local-db.js` — as mesmas regras do servidor,
   rodando no navegador contra o Supabase ou o `localStorage`.
6. `index.html` e `styles.css` — estrutura e aparência.

Conceitos do seu curso de lógica para procurar no código:

- **Condição com E (AND):** `filteredProviders` em `app.js`.
- **Variáveis e cálculo:** total = preço × quantidade, em `createBooking`
  no `server.js` (e mostrado ao vivo na janela de contratar).
- **Estados:** `ALLOWED_TRANSITIONS` no `server.js` — pendente →
  confirmada → concluída, sem pular etapa.
- **Validação:** "não confiar na entrada" — o servidor confere tudo de
  novo, mesmo que a tela já tenha conferido.
- **Repetição (laço):** a lista de prestadores é desenhada repetindo o
  cartão para cada item (`.map` em `renderProviders`).

## Testar sem clicar

```bash
node test.mjs
```

Sobe o servidor numa porta de teste, com banco temporário, e confere o
fluxo completo: cadastrar → contratar (com total) → confirmar → concluir →
avaliar, além das regras que devem dar erro. Não mexe nos seus dados.

## Publicar para outras pessoas acessarem

O site já está publicado no **GitHub Pages**:
<https://anaclaragaldinomz.github.io/marketplace-de-servicos/>
(os arquivos da tela na raiz do repositório, com caminhos relativos —
é isso que o Pages entrega). Com o `config.js` preenchido, ele usa o
banco compartilhado no Supabase (ver "A rede de vendas" lá em cima);
sem preencher, cai para o modo local de cada visitante.

O servidor Node continua existindo para rodar local/estudar
(`node server.js`, porta da variável `PORT`). Ele não é necessário
para a rede: Pages + Supabase já dão conta, sem servidor próprio.

Antes de divulgar o link como rede de verdade, releia os avisos
honestos lá em cima — principalmente: **sem login, qualquer visitante
pode alterar os dados**. Login com contas separadas é o próximo passo
para produção.

## Estrutura da pasta

```text
marketplace-de-servicos/
├── index.html       # site do GitHub Pages: estrutura da página
├── styles.css       # site do GitHub Pages: aparência
├── app.js           # site do GitHub Pages: comportamento da tela
├── config.js        # URL + anon key do Supabase (placeholder = modo local)
├── supabase-db.js   # rede compartilhada (Supabase/Postgres via REST)
├── local-db.js      # modo local de reserva (localStorage)
├── pagamentos.js    # comissão de 10% + pedir cobrança (Pix/cartão)
├── supabase/
│   ├── schema.sql   # tabelas, regras, índices e RLS (rodar no SQL Editor)
│   ├── pagamentos.sql # payments + selo de pagamento (rodar depois)
│   ├── seed.sql     # 4 prestadores de exemplo (opcional)
│   └── functions/   # Edge Functions (Deno): criar-cobranca e
│                    # webhook-mercado-pago (token só em segredo)
├── .nojekyll        # diz ao GitHub Pages para entregar os arquivos como estão
├── server.js        # servidor Node + API + regras do sistema
├── public/          # cópia da tela que o servidor Node entrega
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── config.js
│   ├── supabase-db.js
│   ├── pagamentos.js
│   └── local-db.js
├── seed.mjs         # exemplos fictícios no modo servidor (opcional)
├── test.mjs         # teste automático do fluxo completo (servidor)
├── package.json     # nome, scripts (start/test/seed)
├── .gitignore       # data/ e temporários ficam fora do GitHub
├── README.md        # este guia
└── data/            # criado ao rodar o servidor; NÃO vai para o GitHub
```

> Os arquivos da tela existem em dois lugares (raiz e `public/`) com o
> mesmo conteúdo: a raiz é o que o GitHub Pages publica, e `public/` é
> o que o `server.js` entrega. Se um dia editar a tela, edite um e
> copie para o outro para os dois modos continuarem iguais.
