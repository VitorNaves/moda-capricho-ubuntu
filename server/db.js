const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const { agora } = require('./util');

const SCHEMA_V1 = `
CREATE TABLE usuarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin','gerente','caixa')),
  ativo INTEGER NOT NULL DEFAULT 1,
  deve_trocar_senha INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL
);
CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id),
  criado_em TEXT NOT NULL,
  expira_em TEXT NOT NULL
);
CREATE TABLE categorias (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ativo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE produtos (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  tipo TEXT NOT NULL DEFAULT '',
  marca TEXT NOT NULL DEFAULT '',
  custo_cents INTEGER NOT NULL CHECK (custo_cents >= 0),
  preco_cents INTEGER NOT NULL CHECK (preco_cents >= 0),
  ativo INTEGER NOT NULL DEFAULT 1,
  publicado INTEGER NOT NULL DEFAULT 0,
  link_compra TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL
);
CREATE TABLE produto_fotos (
  id INTEGER PRIMARY KEY,
  produto_id INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  arquivo TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE variacoes (
  id INTEGER PRIMARY KEY,
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  sku TEXT NOT NULL UNIQUE,
  tamanho TEXT NOT NULL COLLATE NOCASE,
  cor TEXT NOT NULL COLLATE NOCASE,
  estoque INTEGER NOT NULL DEFAULT 0 CHECK (estoque >= 0),
  estoque_minimo INTEGER NOT NULL DEFAULT 2 CHECK (estoque_minimo >= 0),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  UNIQUE (produto_id, tamanho, cor)
);
CREATE TABLE movimentacoes (
  id INTEGER PRIMARY KEY,
  variacao_id INTEGER NOT NULL REFERENCES variacoes(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('entrada','venda','ajuste','devolucao','cancelamento')),
  quantidade INTEGER NOT NULL,
  estoque_apos INTEGER NOT NULL,
  custo_unit_cents INTEGER,
  motivo TEXT NOT NULL DEFAULT '',
  venda_id INTEGER,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL
);
CREATE INDEX idx_mov_var ON movimentacoes(variacao_id, criado_em);
CREATE INDEX idx_mov_data ON movimentacoes(criado_em);
CREATE TABLE vendas (
  id INTEGER PRIMARY KEY,
  chave TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'concluida' CHECK (status IN ('concluida','cancelada')),
  subtotal_cents INTEGER NOT NULL,
  desconto_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  custo_cents INTEGER NOT NULL,
  forma_pagamento TEXT NOT NULL,
  valor_recebido_cents INTEGER,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL,
  cancelada_em TEXT,
  cancelada_por INTEGER REFERENCES usuarios(id),
  motivo_cancelamento TEXT
);
CREATE INDEX idx_vendas_data ON vendas(criado_em);
CREATE TABLE venda_itens (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER NOT NULL REFERENCES vendas(id),
  variacao_id INTEGER NOT NULL REFERENCES variacoes(id),
  produto_id INTEGER NOT NULL REFERENCES produtos(id),
  produto_nome TEXT NOT NULL,
  categoria_id INTEGER NOT NULL,
  categoria_nome TEXT NOT NULL,
  sku TEXT NOT NULL,
  tamanho TEXT NOT NULL,
  cor TEXT NOT NULL,
  qtd INTEGER NOT NULL CHECK (qtd > 0),
  preco_cents INTEGER NOT NULL,
  custo_cents INTEGER NOT NULL,
  qtd_devolvida INTEGER NOT NULL DEFAULT 0,
  CHECK (qtd_devolvida >= 0 AND qtd_devolvida <= qtd)
);
CREATE INDEX idx_itens_venda ON venda_itens(venda_id);
CREATE TABLE devolucoes (
  id INTEGER PRIMARY KEY,
  venda_id INTEGER NOT NULL REFERENCES vendas(id),
  venda_item_id INTEGER NOT NULL REFERENCES venda_itens(id),
  qtd INTEGER NOT NULL CHECK (qtd > 0),
  valor_cents INTEGER NOT NULL,
  custo_revertido_cents INTEGER NOT NULL,
  repor_estoque INTEGER NOT NULL,
  motivo TEXT NOT NULL DEFAULT '',
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL
);
CREATE TABLE despesas (
  id INTEGER PRIMARY KEY,
  descricao TEXT NOT NULL,
  categoria TEXT NOT NULL,
  valor_cents INTEGER NOT NULL CHECK (valor_cents > 0),
  data TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL,
  removida INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE auditoria (
  id INTEGER PRIMARY KEY,
  usuario_id INTEGER,
  usuario_nome TEXT,
  acao TEXT NOT NULL,
  entidade TEXT,
  entidade_id INTEGER,
  detalhes TEXT,
  criado_em TEXT NOT NULL
);
CREATE INDEX idx_aud_data ON auditoria(criado_em);
CREATE TABLE configuracoes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
`;

const CONFIG_PADRAO = {
  loja_nome: 'Capricho',
  whatsapp: '',
  mensagem_whatsapp: 'Olá! Tenho interesse nesta peça da Capricho:',
  etiqueta_largura_mm: '60',
  etiqueta_altura_mm: '40',
  estoque_minimo_padrao: '2',
  desconto_max_caixa_pct: '10',
  taxa_credito_pct: '0',
  taxa_debito_pct: '0',
  fuso: '-03:00',
};

const CATEGORIAS_PADRAO = ['Blusas', 'Camisetas', 'Calças', 'Shorts', 'Vestidos', 'Saias', 'Casacos', 'Acessórios', 'Outros'];

function migrate(db) {
  const v = db.pragma('user_version', { simple: true });
  if (v < 1) {
    db.transaction(() => {
      db.exec(SCHEMA_V1);
      const cfg = db.prepare('INSERT INTO configuracoes (chave, valor) VALUES (?, ?)');
      for (const [k, val] of Object.entries(CONFIG_PADRAO)) cfg.run(k, val);
      const cat = db.prepare('INSERT INTO categorias (nome) VALUES (?)');
      for (const n of CATEGORIAS_PADRAO) cat.run(n);
      db.pragma('user_version = 1');
    })();
  }
}

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

module.exports = { openDb, CONFIG_PADRAO };
