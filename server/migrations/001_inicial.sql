CREATE TABLE usuarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('admin','mesario','apresentacao')),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em INTEGER NOT NULL
);

CREATE TABLE permissoes (
  papel TEXT NOT NULL,
  permissao TEXT NOT NULL,
  PRIMARY KEY (papel, permissao)
) WITHOUT ROWID;

INSERT INTO permissoes VALUES
 ('admin','painel.ver'),('admin','votacoes.gerir'),('admin','sessoes.gerir'),('admin','participantes.gerir'),
 ('admin','urnas.gerir'),('admin','resultados.ver'),('admin','relatorios.emitir'),('admin','apresentacao.ver'),
 ('admin','apresentacao.controlar'),('admin','usuarios.gerir'),('admin','auditoria.ver'),('admin','config.gerir'),
 ('mesario','painel.ver'),('mesario','sessoes.gerir'),('mesario','participantes.gerir'),
 ('apresentacao','apresentacao.ver'),('apresentacao','apresentacao.controlar');

CREATE TABLE logins (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expira_em INTEGER NOT NULL
);

CREATE TABLE imagens (
  id TEXT PRIMARY KEY,
  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png')),
  dados BLOB NOT NULL
);

CREATE TABLE configuracoes (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);

CREATE TABLE votacoes (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  descricao TEXT NOT NULL DEFAULT '',
  igreja TEXT NOT NULL,
  data TEXT NOT NULL,
  local TEXT NOT NULL DEFAULT '',
  responsavel TEXT NOT NULL DEFAULT '',
  logo_id TEXT REFERENCES imagens(id),
  previstos INTEGER CHECK (previstos IS NULL OR previstos >= 0),
  permite_multiplos INTEGER NOT NULL DEFAULT 1,
  autorizacao_avulsa INTEGER NOT NULL DEFAULT 0,
  desempate TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'rascunho'
    CHECK (status IN ('rascunho','aguardando','andamento','pausada','encerrada','arquivada')),
  criada_em INTEGER NOT NULL,
  iniciada_em INTEGER,
  encerrada_em INTEGER,
  ativa INTEGER GENERATED ALWAYS AS (CASE WHEN status IN ('andamento','pausada') THEN 1 END) VIRTUAL
);
CREATE UNIQUE INDEX uma_votacao_ativa ON votacoes(ativa);

CREATE TABLE categorias (
  id INTEGER PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL,
  vagas INTEGER NOT NULL DEFAULT 1 CHECK (vagas BETWEEN 1 AND 20),
  UNIQUE (votacao_id, nome)
);

CREATE TABLE candidatos (
  id INTEGER PRIMARY KEY,
  categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  nome_exibicao TEXT NOT NULL,
  foto_id TEXT REFERENCES imagens(id),
  descricao TEXT NOT NULL DEFAULT '',
  ordem INTEGER NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  principal INTEGER NOT NULL DEFAULT 1,
  nascimento TEXT,
  membresia TEXT,
  UNIQUE (categoria_id, nome)
);

CREATE TABLE participantes (
  id INTEGER PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  documento TEXT NOT NULL DEFAULT '',
  presente_em INTEGER,
  UNIQUE (votacao_id, nome, documento)
);

CREATE TABLE urnas (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL UNIQUE,
  token_hash TEXT UNIQUE,
  pareamento_hash TEXT,
  pareamento_expira INTEGER,
  ativa INTEGER NOT NULL DEFAULT 1,
  ultimo_contato INTEGER
);

CREATE TABLE sessoes (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id),
  urna_id INTEGER REFERENCES urnas(id),
  status TEXT NOT NULL CHECK (status IN ('autorizada','andamento','concluida','interrompida','cancelada')),
  autorizada_em INTEGER NOT NULL,
  iniciada_em INTEGER,
  encerrada_em INTEGER,
  ultimo_voto_em INTEGER,
  ultimo_contato INTEGER,
  feitas INTEGER NOT NULL DEFAULT 0,
  interrupcoes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (votacao_id, codigo)
);
CREATE UNIQUE INDEX uma_sessao_por_urna ON sessoes(urna_id) WHERE status IN ('autorizada','andamento','interrompida');
CREATE INDEX sessoes_votacao ON sessoes(votacao_id, status);

-- Participação: o vínculo com a sessão existe somente enquanto ela está aberta.
CREATE TABLE autorizacoes (
  id INTEGER PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id) ON DELETE CASCADE,
  participante_id INTEGER REFERENCES participantes(id),
  codigo_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ativa','em_uso','utilizada','revogada')),
  sessao_id TEXT UNIQUE REFERENCES sessoes(id),
  UNIQUE (votacao_id, codigo_hash),
  CHECK (status = 'em_uso' OR sessao_id IS NULL)
);
CREATE UNIQUE INDEX uma_autorizacao_por_participante ON autorizacoes(participante_id) WHERE status <> 'revogada';

CREATE TABLE escolhas_temporarias (
  sessao_id TEXT NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE,
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  cifra BLOB NOT NULL,
  PRIMARY KEY (sessao_id, categoria_id)
) WITHOUT ROWID;

-- Votos anônimos: sem sessão, participante, urna ou horário; ordem física aleatória.
CREATE TABLE votos (
  id BLOB PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id),
  categoria_id INTEGER NOT NULL REFERENCES categorias(id),
  candidato_id INTEGER NOT NULL REFERENCES candidatos(id)
) WITHOUT ROWID;
CREATE INDEX votos_apuracao ON votos(votacao_id, categoria_id, candidato_id);

CREATE TABLE resultados (
  votacao_id TEXT PRIMARY KEY REFERENCES votacoes(id),
  dados TEXT NOT NULL,
  hash TEXT NOT NULL,
  assinatura TEXT NOT NULL,
  consolidado_em INTEGER NOT NULL
);

CREATE TABLE relatorios (
  id TEXT PRIMARY KEY,
  votacao_id TEXT NOT NULL REFERENCES votacoes(id),
  emitido_em INTEGER NOT NULL,
  emitido_por TEXT NOT NULL,
  verificacao TEXT NOT NULL UNIQUE
);

CREATE TABLE auditoria (
  id INTEGER PRIMARY KEY,
  em INTEGER NOT NULL,
  usuario TEXT NOT NULL,
  acao TEXT NOT NULL,
  detalhes TEXT NOT NULL,
  ip TEXT NOT NULL,
  hash TEXT NOT NULL
);

CREATE TRIGGER votos_sem_update BEFORE UPDATE ON votos BEGIN SELECT RAISE(ABORT,'Votos registrados não podem ser alterados'); END;
CREATE TRIGGER votos_sem_delete BEFORE DELETE ON votos BEGIN SELECT RAISE(ABORT,'Votos registrados não podem ser excluídos'); END;
CREATE TRIGGER votos_so_em_andamento BEFORE INSERT ON votos
WHEN (SELECT status FROM votacoes WHERE id = NEW.votacao_id) <> 'andamento'
BEGIN SELECT RAISE(ABORT,'A votação não está em andamento'); END;

CREATE TRIGGER resultados_sem_update BEFORE UPDATE ON resultados BEGIN SELECT RAISE(ABORT,'A apuração é imutável'); END;
CREATE TRIGGER resultados_sem_delete BEFORE DELETE ON resultados BEGIN SELECT RAISE(ABORT,'A apuração é imutável'); END;
CREATE TRIGGER auditoria_sem_update BEFORE UPDATE ON auditoria BEGIN SELECT RAISE(ABORT,'A auditoria é imutável'); END;
CREATE TRIGGER auditoria_sem_delete BEFORE DELETE ON auditoria BEGIN SELECT RAISE(ABORT,'A auditoria é imutável'); END;
CREATE TRIGGER sessao_concluida_sem_update BEFORE UPDATE ON sessoes WHEN OLD.status = 'concluida'
BEGIN SELECT RAISE(ABORT,'Sessões concluídas não podem ser editadas'); END;
CREATE TRIGGER sessao_concluida_sem_delete BEFORE DELETE ON sessoes WHEN OLD.status = 'concluida'
BEGIN SELECT RAISE(ABORT,'Sessões concluídas não podem ser excluídas'); END;

CREATE TRIGGER votacao_bloqueada BEFORE UPDATE OF nome, descricao, igreja, data, local, responsavel, logo_id, previstos, permite_multiplos, autorizacao_avulsa, desempate ON votacoes
WHEN OLD.status NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
CREATE TRIGGER votacao_sem_retrocesso BEFORE UPDATE OF status ON votacoes
WHEN (OLD.status IN ('encerrada','arquivada') AND NEW.status NOT IN ('encerrada','arquivada'))
  OR (OLD.status IN ('andamento','pausada') AND NEW.status NOT IN ('andamento','pausada','encerrada'))
BEGIN SELECT RAISE(ABORT,'Mudança de situação não permitida'); END;
CREATE TRIGGER votacao_exclusao BEFORE DELETE ON votacoes WHEN OLD.status <> 'rascunho'
BEGIN SELECT RAISE(ABORT,'Somente rascunhos podem ser excluídos'); END;

CREATE TRIGGER categoria_ins BEFORE INSERT ON categorias
WHEN (SELECT status FROM votacoes WHERE id = NEW.votacao_id) NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
CREATE TRIGGER categoria_upd BEFORE UPDATE ON categorias
WHEN (SELECT status FROM votacoes WHERE id = OLD.votacao_id) NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
CREATE TRIGGER categoria_del BEFORE DELETE ON categorias
WHEN (SELECT status FROM votacoes WHERE id = OLD.votacao_id) <> 'rascunho'
BEGIN SELECT RAISE(ABORT,'Categorias só podem ser excluídas em rascunho'); END;
CREATE TRIGGER candidato_ins BEFORE INSERT ON candidatos
WHEN (SELECT v.status FROM categorias c JOIN votacoes v ON v.id = c.votacao_id WHERE c.id = NEW.categoria_id) NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
CREATE TRIGGER candidato_upd BEFORE UPDATE ON candidatos
WHEN (SELECT v.status FROM categorias c JOIN votacoes v ON v.id = c.votacao_id WHERE c.id = OLD.categoria_id) NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
CREATE TRIGGER candidato_del BEFORE DELETE ON candidatos
WHEN (SELECT v.status FROM categorias c JOIN votacoes v ON v.id = c.votacao_id WHERE c.id = OLD.categoria_id) NOT IN ('rascunho','aguardando')
BEGIN SELECT RAISE(ABORT,'Configuração eleitoral bloqueada'); END;
