-- beta 0.9.0: integração com bancos (Pluggy / Open Finance).
--
-- Cada "item" é uma conexão com uma instituição feita pela Pluggy (ex.: Nubank, Itaú ou o Meu Pluggy).
-- Um item pertence a um usuário do Finance; as transações que chegam dele entram na tabela
-- `transactions` com source = 'bank' e id "pg_<id da Pluggy>", então nunca duplicam.

CREATE TABLE bank_items (
  item_id      TEXT PRIMARY KEY,                 -- id do item na Pluggy
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connector    TEXT NOT NULL DEFAULT '',         -- nome da instituição
  image_url    TEXT NOT NULL DEFAULT '',         -- logo da instituição (vem da Pluggy)
  status       TEXT NOT NULL DEFAULT '',         -- UPDATED, UPDATING, LOGIN_ERROR, OUTDATED...
  error        TEXT NOT NULL DEFAULT '',         -- mensagem de erro da última atualização na Pluggy
  accounts     TEXT NOT NULL DEFAULT '[]',       -- JSON: [{ id, name, type, number }]
  import_from  TEXT NOT NULL,                    -- "YYYY-MM-DD": transações antes disso não entram
  last_import  INTEGER NOT NULL DEFAULT 0,       -- quando buscamos transações pela última vez (ms)
  last_result  TEXT NOT NULL DEFAULT '{}',       -- JSON: { imported, skipped, error? }
  pluggy_updated_at TEXT NOT NULL DEFAULT '',    -- última atualização do item na Pluggy
  consent_expires_at TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);

CREATE INDEX idx_bank_items_user ON bank_items (user_id);
