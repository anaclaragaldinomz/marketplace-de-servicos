# Marketplace de Serviços

Um "iFood de empregos": prestadores se cadastram com **categoria,
especialidade, região e preço**; o cliente **filtra, escolhe e contrata**;
depois do serviço, **avalia** com nota e comentário.

## Site funcionando (GitHub Pages)

👉 **https://anaclaragaldinomz.github.io/marketplace-de-servicos/**

É só abrir o link: a tela já vem com prestadores fictícios de exemplo
(com "Exemplo:" no nome) para demonstrar, e dá para cadastrar, editar,
excluir, contratar, confirmar, concluir e avaliar.

> **Aviso honesto sobre os dados no site publicado:** no GitHub Pages
> não há servidor nem login. Os dados ficam salvos **só no navegador
> de cada pessoa** (`localStorage`): o que você cadastrar no seu
> computador não aparece no computador de outra pessoa, e limpar os
> dados do navegador apaga tudo. Para demonstração e estudo está
> ótimo; para uso real, com todo mundo vendo os mesmos prestadores,
> seria preciso um servidor com banco de dados e contas de usuário.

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

No **site publicado**, a tela já abre populada com os prestadores de
exemplo. No **modo servidor**, o sistema começa **vazio**: cadastre o
primeiro prestador na aba **Sou prestador**, ou, com o servidor rodando,
abra **outro terminal** na mesma pasta e rode:

```bash
node seed.mjs
```

Isso cadastra 4 prestadores fictícios de exemplo (com "Exemplo:" no nome,
para ninguém confundir com gente de verdade). Eles podem ser editados ou
excluídos na aba **Sou prestador**.

## Onde os dados ficam salvos

- **Site publicado (GitHub Pages):** no navegador de cada pessoa
  (`localStorage`, chave `marketplace-de-servicos-db-v1`). Na primeira
  visita entram os prestadores de exemplo; depois vale o que a pessoa
  cadastrou/editou/excluiu naquele navegador.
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
     Ele detecta sozinho: se houver servidor respondendo em `/api/...`,
     usa o servidor; no GitHub Pages, usa o modo local.
   - `local-db.js` — o modo local: as mesmas regras do `server.js`,
     salvando no navegador (`localStorage`) em vez de num arquivo.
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
3. **O banco de dados** — `data/db.json`
   Três listas: `providers`, `bookings` e `reviews` — as mesmas três
   tabelas da versão original, agora num arquivo JSON.

## O que mudou na adaptação

| Versão que você testou | Esta versão |
|---|---|
| React + TypeScript na tela | HTML + CSS + JavaScript puro |
| Biblioteca interna (`@hatch/space-sdk`) | Node.js puro, zero dependências |
| Banco SQLite via Drizzle | Arquivo `data/db.json` |
| Só rodava dentro da Lume | Roda em qualquer computador / servidor Node |
| — | Site estático no GitHub Pages, com modo local (`localStorage`) |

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
   servidor e modo local.
4. `local-db.js` — as mesmas regras do servidor, rodando no navegador.
5. `index.html` e `styles.css` — estrutura e aparência.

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
(os arquivos `index.html`, `styles.css`, `app.js` e `local-db.js` da
raiz do repositório, com caminhos relativos — é isso que o Pages
entrega). Nesse modo os dados ficam no navegador de cada visitante,
como explicado no aviso lá em cima.

Se um dia quiser todo mundo vendo os **mesmos** dados, aí é publicar o
servidor Node em algum serviço que rode Node.js (Render, Railway,
Fly.io, uma VPS...). O comando de início é `node server.js` e a porta
vem da variável de ambiente `PORT`, que esses serviços já definem.

Dois avisos honestos antes de publicar de verdade:

- **Sem login:** qualquer pessoa que abrir o site pode cadastrar, editar e
  excluir prestadores e mexer nas contratações. Para demonstração e estudo
  está ótimo; para uso público real, o próximo passo seria contas de
  usuário (cliente e prestador separados).
- **Dados em arquivo:** em serviços gratuitos o disco costuma ser
  temporário — o `data/db.json` pode sumir num reinício. Para valer,
  troque por um banco de dados de verdade (a lógica das ações continua a
  mesma, só muda onde salva).
- **Pagamento:** não passa pelo site; é combinado direto com o prestador,
  igual à versão original.

## Estrutura da pasta

```text
marketplace-de-servicos/
├── index.html       # site do GitHub Pages: estrutura da página
├── styles.css       # site do GitHub Pages: aparência
├── app.js           # site do GitHub Pages: comportamento da tela
├── local-db.js      # modo local (localStorage), mesmas regras do servidor
├── .nojekyll        # diz ao GitHub Pages para entregar os arquivos como estão
├── server.js        # servidor Node + API + regras do sistema
├── public/          # cópia da tela que o servidor Node entrega
│   ├── index.html
│   ├── styles.css
│   ├── app.js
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
