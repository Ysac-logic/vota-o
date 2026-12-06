-- Banco de pessoas: cadastro prévio, antes de escolher o cargo de cada uma.
CREATE TABLE pessoas (
  id INTEGER PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  nome_exibicao TEXT NOT NULL,
  foto_id TEXT REFERENCES imagens(id),
  descricao TEXT NOT NULL DEFAULT '',
  nascimento TEXT,
  membresia TEXT,
  criada_em INTEGER NOT NULL,
  UNIQUE (votacao_id, nome)
);

INSERT OR IGNORE INTO pessoas (votacao_id, nome, nome_exibicao, foto_id, descricao, nascimento, membresia, criada_em)
  SELECT c.votacao_id, x.nome, x.nome_exibicao, x.foto_id, x.descricao, x.nascimento, x.membresia,
    CAST(strftime('%s', 'now') AS INTEGER) * 1000
  FROM candidatos x JOIN categorias c ON c.id = x.categoria_id
  ORDER BY x.id;
