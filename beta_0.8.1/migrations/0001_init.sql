-- Banco do Finance (Cloudflare D1 / SQLite).
--
-- Cada usuário tem:
--   - um "estado" (categorias, metas, orçamento, contas, ajustes) guardado como JSON;
--   - as transações numa tabela própria, uma linha por transação.
-- As transações ficam separadas porque a integração com bancos vai inserir linhas aqui direto no servidor.
--
-- Sincronização: cada gravação aumenta o contador `rev` do usuário e marca as linhas alteradas com ele.
-- O app pede "o que mudou depois da revisão X" e recebe só a diferença.

CREATE TABLE users (
  id         TEXT PRIMARY KEY,           -- e-mail em minúsculas (vem do login)
  email      TEXT NOT NULL,
  rev        INTEGER NOT NULL DEFAULT 0, -- última revisão gravada
  created_at INTEGER NOT NULL
);

CREATE TABLE user_state (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,              -- JSON sem as transações
  rev        INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE transactions (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,              -- JSON da transação (mesmo formato do app)
  date       TEXT NOT NULL,              -- "YYYY-MM-DD", para consultas por período
  source     TEXT NOT NULL DEFAULT 'app',-- 'app' ou, no futuro, 'bank'
  deleted    INTEGER NOT NULL DEFAULT 0, -- 1 = apagada (mantida para avisar os outros aparelhos)
  rev        INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX idx_tx_user_rev ON transactions (user_id, rev);
CREATE INDEX idx_tx_user_date ON transactions (user_id, date);
