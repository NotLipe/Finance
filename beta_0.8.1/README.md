# Finance — beta 0.8.1

Tudo da alpha 0.7, agora rodando na **Cloudflare**:

- **Worker** (`src/worker.js`): serve o site (`public/`) e a API `/api/...`.
- **D1** (`migrations/`): banco SQLite com os dados de cada usuário.
- **Cloudflare Access**: tela de login na frente do site; só e-mails liberados entram.
- **Sincronização** (`public/js/sync.js`): computador e celular veem os mesmos dados. Sem internet, o app continua salvando no navegador e envia quando a conexão volta.

```
beta_0.8.1/
├── public/            site (HTML/CSS/JS, igual às alphas)
├── src/worker.js      API: /api/me e /api/sync
├── src/auth.js        confere o login do Cloudflare Access
├── migrations/        tabelas do banco D1
├── wrangler.jsonc     configuração do Worker
└── package.json       scripts: dev, db:migrate, deploy
```

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) (versão 20 ou mais nova).

```bash
cd beta_0.8.1
npm install
copy .dev.vars.example .dev.vars    # no PowerShell/CMD (no Linux/Mac: cp)
npm run dev
```

Abra http://localhost:8787. Localmente não tem tela de login: o e-mail de `.dev.vars` é usado como usuário de teste, e o banco é uma cópia local (fica em `.wrangler/`).

## Publicar na Cloudflare (primeira vez)

Faça na pasta `beta_0.8.1`, no PowerShell.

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

## Levar seus dados do localhost

Na versão antiga (localhost), vá em **Ajustes → Exportar backup**. Na versão da nuvem, **Ajustes → Restaurar backup**. Os dados sobem sozinhos.

Na primeira vez que você entra, se a nuvem estiver vazia, o que estiver no navegador sobe. Se a nuvem já tiver dados, eles substituem os do navegador.

## Depois de publicado

- Mudou algo no código: `npm run deploy`.
- Criou uma migração nova em `migrations/`: `npm run db:migrate` e depois `npm run deploy`.
- Ver o banco: painel → **Storage & Databases → D1 → finance-db → Console**.
- Logs do Worker: painel → **Workers & Pages → finance → Logs**.
- (Opcional) Deploy automático: em **Workers & Pages → finance → Settings → Builds**, conecte o repositório do GitHub com *root directory* `beta_0.8.1`.

## Segurança

- Nenhum segredo vai para o código (o repositório é público). `.dev.vars` está no `.gitignore`.
- O Worker não confia só no Access: confere a assinatura do token (`Cf-Access-Jwt-Assertion`), o público (AUD), o emissor e a validade em toda chamada. Sem `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` preenchidos, ninguém entra.
- O usuário de teste de `.dev.vars` só funciona em `localhost`.
- Cada usuário só lê e grava os próprios dados (tudo é filtrado pelo e-mail do login).

## API (para a próxima etapa: bancos)

| Rota | O que faz |
|---|---|
| `GET /api/me` | e-mail logado |
| `GET /api/sync?since=N` | o que mudou desde a revisão `N` (estado + transações) |
| `POST /api/sync` | envia `{state, upserts, deletes}` e devolve a nova revisão |

As transações ficam em uma tabela própria com a coluna `source`. A integração com bancos vai inserir linhas com `source='bank'` direto no servidor, e o app recebe na próxima sincronização.
