# Finance — beta 0.9.0

Tudo da beta 0.8.1 (site na Cloudflare, login com Access, sincronização entre aparelhos) **mais a integração com bancos**, a função principal do projeto daqui para frente:

- **Bancos** (novo item do menu): conecte suas contas e cartões pelo **Open Finance**, via **Pluggy**. As transações chegam sozinhas, já com categoria, e ficam em **"A revisar"** até você dar OK.
- **Categoria automática**: regras por palavra-chave (as mesmas da importação CSV), reconhecimento de assinaturas e a categoria da própria Pluggy. Quando você corrige uma, a próxima compra com a mesma descrição já vem certa.
- **Sem contar duas vezes**: pagamento de fatura (quando o cartão também está conectado) e transferência entre contas suas ficam de fora. Se uma transação do banco parece a mesma de uma lançada à mão, o app avisa e você escolhe qual fica.
- **Como as transações chegam**: aviso da Pluggy na hora (webhook), rotina automática a cada 4 horas e o botão **Atualizar**.
- Aviso na **Visão geral** e número no menu quando há transações para revisar; etiqueta "banco" na lista de transações.

```
beta_0.9.0/
├── public/            site (HTML/CSS/JS)
│   └── js/bank.js     conexões e widget da Pluggy (lado do app)
│   └── js/views/banks.js  tela Bancos
├── src/worker.js      API: /api/me, /api/sync e /api/bank/...
├── src/bank.js        importação das transações, webhook e rotina agendada
├── src/pluggy.js      cliente da API da Pluggy (credenciais só no servidor)
├── src/auth.js        confere o login do Cloudflare Access
├── migrations/        tabelas do banco D1 (0002 = conexões com bancos)
├── wrangler.jsonc     configuração do Worker (inclui o cron)
└── package.json       scripts: dev, db:migrate, deploy
```

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) (versão 20 ou mais nova).

```bash
cd beta_0.9.0
npm install
copy .dev.vars.example .dev.vars    # no PowerShell/CMD (no Linux/Mac: cp)
npm run dev
```

Abra http://localhost:8787. Localmente não tem tela de login: o e-mail de `.dev.vars` é usado como usuário de teste, e o banco é uma cópia local (fica em `.wrangler/`).

Para testar a tela Bancos no seu computador, coloque `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET` no `.dev.vars`. Localmente não chega webhook (a Pluggy não alcança o seu PC); use o botão **Atualizar**.

## Publicar na Cloudflare (primeira vez)

Faça na pasta `beta_0.9.0`, no PowerShell.

**1. Entrar na sua conta**

```bash
npx wrangler login
```

Abre o navegador para você autorizar.

**2. Criar o banco**

```bash
npx wrangler d1 create finance-db
```

O comando mostra um `database_id`. Cole esse valor em `wrangler.jsonc`, no lugar de `COLE-AQUI-O-ID-DO-BANCO`.

**3. Criar as tabelas no banco da nuvem**

```bash
npm run db:migrate
```

**4. Publicar o site**

```bash
npm run deploy
```

No fim aparece o endereço, algo como `https://finance.SEU-SUBDOMINIO.workers.dev`. Se abrir agora, a API responde "Não autenticado": é esperado, falta o login.

**5. Ligar o Cloudflare Access (login)**

No painel da Cloudflare, vá em **Zero Trust** (na primeira vez ele pede um nome de equipe e um plano; escolha o **Free**, até 50 usuários).

1. **Access → Applications → Add an application → Self-hosted**.
2. Nome: `Finance`. Em domínio, coloque o endereço do passo 4 (`finance.SEU-SUBDOMINIO.workers.dev`).
3. Crie uma **policy**: Action **Allow**, regra **Emails** com o seu e-mail (e de quem mais for testar).
4. Login: o **One-time PIN** (código por e-mail) já vem ligado. Se quiser "Entrar com Google", adicione em **Settings → Authentication**.
5. Salve. Na página da aplicação, copie a **Application Audience (AUD) Tag**.

> Atalho: em **Workers & Pages → finance → Settings → Domains & Routes**, a opção de habilitar o Cloudflare Access no `workers.dev` cria essa aplicação para você e mostra a AUD.

**6. Contar ao Worker qual é o seu Access**

Em `wrangler.jsonc`, preencha:

```jsonc
"ACCESS_TEAM_DOMAIN": "https://SUA-EQUIPE.cloudflareaccess.com",
"ACCESS_AUD": "a-tag-que-voce-copiou"
```

O nome da equipe está em **Zero Trust → Settings → Custom Pages** (ou no próprio endereço da tela de login). Publique de novo:

```bash
npm run deploy
```

Pronto: abra o endereço no computador e no celular, faça login com o mesmo e-mail e os dados ficam iguais nos dois. O rodapé do menu mostra "Sincronizado".

Para ligar os bancos, siga os passos 3 a 7 da próxima seção.

## Já publicou a 0.8.1? Passo a passo para a 0.9.0

Faça na pasta `beta_0.9.0`, no PowerShell.

**1. Baixar e instalar**

```bash
git pull
```

```bash
cd beta_0.9.0
```

```bash
npm install
```

**2. Trazer suas configurações da 0.8.1**

Abra `beta_0.8.1/wrangler.jsonc` e copie para `beta_0.9.0/wrangler.jsonc` os três valores que você preencheu: `database_id`, `ACCESS_TEAM_DOMAIN` e `ACCESS_AUD`. É o mesmo Worker e o mesmo banco; seus dados continuam lá. **Salve o arquivo.**

**3. Criar a conta na Pluggy (grátis para uso pessoal)**

1. Entre em **dashboard.pluggy.ai** e crie a conta.
2. Crie uma **aplicação** (Applications). Ela mostra um **Client ID** e um **Client Secret**.
3. Se houver opção de restringir por IP, deixe desligada: o Worker da Cloudflare não tem IP fixo.
4. Para usar seus dados reais sem pagar, a Pluggy oferece o **Meu Pluggy** (meu.pluggy.ai): você conecta seus bancos lá, pelo Open Finance, e depois escolhe **Meu Pluggy** no widget do Finance. Os nomes exatos das telas da Pluggy podem mudar; se algo não bater, me manda print.

**4. Guardar as chaves como segredos do Worker** (nunca no código, porque o repositório é público)

```bash
npx wrangler secret put PLUGGY_CLIENT_ID
```

```bash
npx wrangler secret put PLUGGY_CLIENT_SECRET
```

Cada comando pede o valor: cole e aperte Enter. Depois, uma chave para proteger o webhook. Gere um texto aleatório com:

```bash
[guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
```

e guarde com:

```bash
npx wrangler secret put PLUGGY_WEBHOOK_TOKEN
```

**5. Atualizar o banco e publicar**

```bash
npm run db:migrate
```

Responda **y**: deve aparecer `0002_bank.sql` com ✅.

```bash
npm run deploy
```

**6. Deixar a Pluggy avisar o Finance (webhook)**

O Access bloqueia tudo que não tem login, inclusive a Pluggy. Libere só o endereço do webhook:

1. **Zero Trust → Access → Applications → Finance → Edit**.
2. Em **Public path overrides**, clique em **Manage public paths** e adicione o caminho `api/bank/webhook` no seu domínio `finance.SEU-SUBDOMINIO.workers.dev`.
3. Salve.

Esse caminho fica público, mas o Worker só aceita avisos com a chave certa (`PLUGGY_WEBHOOK_TOKEN`) e, mesmo assim, só usa o aviso para buscar os dados de novo na Pluggy. Sem esse passo tudo funciona igual, só que as transações chegam pela rotina a cada 4 h ou pelo botão **Atualizar**, em vez de quase na hora.

> Opcional: se o painel da Pluggy mostrar um **segredo de assinatura** de webhook (`whsec_...`), guarde também com `npx wrangler secret put PLUGGY_WEBHOOK_SECRET`. O Worker passa a aceitar avisos assinados.

**7. Conectar**

Abra o Finance, vá em **Bancos → Conectar banco**, escolha a data a partir da qual quer importar (o padrão é o começo do mês) e siga a janela da Pluggy.

Se você já lançou à mão algo desse período, o app marca as transações parecidas como **possível repetida** para você escolher qual fica.

## Levar seus dados do localhost

Na versão antiga (localhost), vá em **Ajustes → Exportar backup**. Na versão da nuvem, **Ajustes → Restaurar backup**. Os dados sobem sozinhos.

Na primeira vez que você entra, se a nuvem estiver vazia, o que estiver no navegador sobe. Se a nuvem já tiver dados, eles substituem os do navegador.

## Depois de publicado

- Mudou algo no código: `npm run deploy`.
- Criou uma migração nova em `migrations/`: `npm run db:migrate` e depois `npm run deploy`.
- Ver o banco: painel → **Storage & Databases → D1 → finance-db → Console**.
- Logs do Worker: painel → **Workers & Pages → finance → Logs**.
- (Opcional) Deploy automático: em **Workers & Pages → finance → Settings → Builds**, conecte o repositório do GitHub com *root directory* `beta_0.9.0`.

## Segurança

- Nenhum segredo vai para o código (o repositório é público). `.dev.vars` está no `.gitignore`.
- O Worker não confia só no Access: confere a assinatura do token (`Cf-Access-Jwt-Assertion`), o público (AUD), o emissor e a validade em toda chamada. Sem `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` preenchidos, ninguém entra.
- O usuário de teste de `.dev.vars` só funciona em `localhost`.
- Cada usuário só lê e grava os próprios dados (tudo é filtrado pelo e-mail do login).
- As credenciais da Pluggy ficam só no servidor (segredos do Worker). O navegador recebe no máximo um *connect token*, que só serve para abrir o widget.
- O acesso ao banco é **só leitura** e autorizado por você no app do banco (Open Finance). O Finance nunca vê sua senha.
- Uma conexão criada por outra pessoa (outro e-mail) não pode ser ligada à sua conta.

## API

| Rota | O que faz |
|---|---|
| `GET /api/me` | e-mail logado |
| `GET /api/sync?since=N` | o que mudou desde a revisão `N` (estado + transações) |
| `POST /api/sync` | envia `{state, upserts, deletes}` e devolve a nova revisão |

| `GET /api/bank` | conexões com bancos e se a Pluggy está configurada |
| `POST /api/bank/connect-token` | token de uso restrito para abrir o widget da Pluggy |
| `POST /api/bank/items` | liga uma conexão `{itemId, importFrom}` e importa |
| `POST /api/bank/items/:id/refresh` | pede dados novos ao banco e importa |
| `DELETE /api/bank/items/:id` | desliga a conexão (as transações ficam) |
| `POST /api/bank/sync` | importa de todas as conexões |
| `POST /api/bank/webhook` | avisos da Pluggy (sem login; exige a chave ou a assinatura) |

As transações do banco entram na tabela `transactions` com `source='bank'` e id `pg_<id da Pluggy>`. O servidor só insere transações novas: se você editou ou apagou uma, ela fica do seu jeito.
