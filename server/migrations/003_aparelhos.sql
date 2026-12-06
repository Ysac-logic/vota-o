-- Quantos candidatos cada eleitor pode escolher por categoria (Econômos: até 3).
ALTER TABLE categorias ADD COLUMN max_escolhas INTEGER NOT NULL DEFAULT 1 CHECK (max_escolhas BETWEEN 1 AND 20);
UPDATE categorias SET max_escolhas = 3
WHERE LOWER(nome) LIKE '%ec_nomo%'
  AND votacao_id IN (SELECT id FROM votacoes WHERE status IN ('rascunho','aguardando'));

-- Urnas passam a ser qualquer aparelho: identificado por id (cookie) e IP, sem pareamento.
ALTER TABLE urnas ADD COLUMN aparelho TEXT;
ALTER TABLE urnas ADD COLUMN ip TEXT;
CREATE UNIQUE INDEX urnas_aparelho ON urnas(aparelho) WHERE aparelho IS NOT NULL;
CREATE INDEX urnas_ip ON urnas(ip);
