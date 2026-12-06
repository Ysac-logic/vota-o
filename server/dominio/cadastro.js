import { randomBytes, randomUUID } from 'node:crypto';
import { dataISO, exigir, inteiro, texto } from '../seguranca.js';

export const CATEGORIAS_PADRAO = ['Secretário', 'Tesoureiro', 'Diretor de Patrimônio', 'Vice-Secretário',
  'Vice-Tesoureiro', 'Ecônomo', 'Diretor de Missões', 'Superintendente da Escola Bíblica Dominical (EBD)'];
export const CRITERIOS = { membresia: 'maior tempo de membresia', idade: 'maior idade' };
export const MAX_PRINCIPAIS = 4;
// Ecônomos: cada eleitor pode escolher até 3; demais categorias, 1.
const escolhasPadrao = (nome) => (/ec.nomo/i.test(nome) ? 3 : 1);
const EDITAVEL = ['rascunho', 'aguardando'];
const normalizar = (s) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

export function votacao(db, id) {
  const v = db.um('SELECT * FROM votacoes WHERE id=?', id);
  exigir(v, 'Votação não encontrada.', 404);
  return { ...v, desempate: JSON.parse(v.desempate) };
}

export function votacaoAtiva(db) {
  return db.um('SELECT * FROM votacoes WHERE ativa=1') ?? null;
}

function editavel(db, id) {
  const v = votacao(db, id);
  exigir(EDITAVEL.includes(v.status), 'Configuração eleitoral bloqueada: a votação já foi iniciada.', 409);
  return v;
}

export const categoriasDe = (db, id) => db.todos('SELECT * FROM categorias WHERE votacao_id=? ORDER BY ordem, id', id);
export const candidatosDe = (db, categoriaId) => db.todos('SELECT * FROM candidatos WHERE categoria_id=? ORDER BY ordem, id', categoriaId);

export function listarVotacoes(db) {
  return db.todos(`SELECT v.id, v.nome, v.igreja, v.data, v.status, v.iniciada_em, v.encerrada_em,
      (SELECT COUNT(*) FROM categorias c WHERE c.votacao_id=v.id) categorias,
      (SELECT COUNT(*) FROM candidatos x JOIN categorias c ON c.id=x.categoria_id WHERE c.votacao_id=v.id AND x.ativo=1) candidatos,
      (SELECT COUNT(*) FROM sessoes s WHERE s.votacao_id=v.id AND s.status='concluida') concluidas
    FROM votacoes v ORDER BY v.criada_em DESC, v.rowid DESC`);
}

export function detalhar(db, id) {
  const v = votacao(db, id);
  return { ...v, categorias: categoriasDe(db, id).map((c) => ({ ...c, candidatos: candidatosDe(db, c.id) })), pessoas: pessoasDe(db, id) };
}

// Cargos em que a pessoa concorre = candidatos da mesma votação com o mesmo nome.
export function pessoasDe(db, votacaoId) {
  const candidatos = db.todos('SELECT x.nome, x.categoria_id FROM candidatos x JOIN categorias c ON c.id=x.categoria_id WHERE c.votacao_id=?', votacaoId);
  return db.todos('SELECT * FROM pessoas WHERE votacao_id=?', votacaoId)
    .map((p) => ({ ...p, categorias: candidatos.filter((x) => normalizar(x.nome) === normalizar(p.nome)).map((x) => x.categoria_id) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function imagemExistente(db, id) {
  if (!id) return null;
  exigir(db.um('SELECT 1 FROM imagens WHERE id=?', id), 'Imagem não encontrada.');
  return id;
}

export function salvarImagem(db, dataUrl) {
  const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+=*)$/.exec(String(dataUrl ?? ''));
  exigir(m, 'Formato de imagem inválido. Use JPG ou PNG.');
  const dados = Buffer.from(m[2], 'base64');
  exigir(dados.length > 60 && dados.length <= 700 * 1024, 'A imagem deve ter no máximo 700 KB após a compressão.');
  const assinatura = m[1] === 'image/jpeg' ? [0xff, 0xd8, 0xff] : [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  exigir(dados.subarray(0, assinatura.length).equals(Buffer.from(assinatura)), 'O conteúdo do arquivo não corresponde ao formato.');
  const id = randomBytes(16).toString('hex');
  db.exec('INSERT INTO imagens VALUES (?,?,?)', id, m[1], dados);
  return id;
}

function camposVotacao(db, d) {
  const criterios = Array.isArray(d.desempate) ? [...new Set(d.desempate)] : [];
  exigir(criterios.every((c) => c in CRITERIOS), 'Critério de desempate inválido.');
  return [
    texto(d.nome, 'Nome da votação'),
    texto(d.descricao, 'Descrição', { max: 1000, opcional: true }),
    texto(d.igreja, 'Igreja local'),
    dataISO(d.data, 'Data'),
    texto(d.local, 'Local', { opcional: true }),
    texto(d.responsavel, 'Responsável', { opcional: true }),
    imagemExistente(db, d.logo_id),
    inteiro(d.previstos, 'Participantes previstos', { max: 100000, opcional: true }),
    d.permite_multiplos === false || d.permite_multiplos === 0 ? 0 : 1,
    d.autorizacao_avulsa ? 1 : 0,
    JSON.stringify(criterios)
  ];
}

const inserirVotacao = (db, id, campos) => db.exec(`INSERT INTO votacoes
  (id,nome,descricao,igreja,data,local,responsavel,logo_id,previstos,permite_multiplos,autorizacao_avulsa,desempate,criada_em)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, ...campos, Date.now());

export function criarVotacao(db, d) {
  const nomes = Array.isArray(d.categorias) ? d.categorias.map((n) => texto(n, 'Categoria')) : CATEGORIAS_PADRAO;
  const id = randomUUID();
  db.tx(() => {
    inserirVotacao(db, id, camposVotacao(db, d));
    nomes.forEach((nome, i) => db.exec('INSERT INTO categorias (votacao_id,nome,ordem,max_escolhas) VALUES (?,?,?,?)', id, nome, i + 1, escolhasPadrao(nome)));
  });
  return id;
}

export function editarVotacao(db, id, d) {
  const atual = editavel(db, id);
  const campos = camposVotacao(db, { ...atual, ...d });
  if (!campos[8]) {
    const nomes = db.todos('SELECT x.nome FROM candidatos x JOIN categorias c ON c.id=x.categoria_id WHERE c.votacao_id=?', id)
      .map((x) => normalizar(x.nome));
    exigir(new Set(nomes).size === nomes.length, 'Há pessoas concorrendo a mais de um cargo. Ajuste os candidatos antes de bloquear.');
  }
  db.exec(`UPDATE votacoes SET nome=?,descricao=?,igreja=?,data=?,local=?,responsavel=?,logo_id=?,previstos=?,
    permite_multiplos=?,autorizacao_avulsa=?,desempate=? WHERE id=?`, ...campos, id);
}

export function excluirVotacao(db, id) {
  exigir(votacao(db, id).status === 'rascunho', 'Somente rascunhos podem ser excluídos.', 409);
  db.exec('DELETE FROM votacoes WHERE id=?', id);
}

export function duplicarVotacao(db, id, { nome, filtro } = {}) {
  const origem = detalhar(db, id);
  const novo = randomUUID();
  db.tx(() => {
    inserirVotacao(db, novo, camposVotacao(db, {
      ...origem,
      nome: (nome ?? `${origem.nome} (cópia)`).slice(0, 120),
      data: new Date().toLocaleDateString('sv')
    }));
    if (!filtro) {
      db.exec(`INSERT INTO pessoas (votacao_id,nome,nome_exibicao,foto_id,descricao,nascimento,membresia,criada_em)
        SELECT ?,nome,nome_exibicao,foto_id,descricao,nascimento,membresia,criada_em FROM pessoas WHERE votacao_id=?`, novo, id);
    }
    let ordem = 0;
    for (const c of origem.categorias) {
      const escolha = filtro ? filtro(c) : { vagas: c.vagas, candidatos: c.candidatos };
      if (!escolha) continue;
      const cat = db.exec('INSERT INTO categorias (votacao_id,nome,ordem,vagas,max_escolhas) VALUES (?,?,?,?,?)',
        novo, c.nome, ++ordem, escolha.vagas, c.max_escolhas ?? 1).lastInsertRowid;
      escolha.candidatos.forEach((x, i) => db.exec(`INSERT INTO candidatos
        (categoria_id,nome,nome_exibicao,foto_id,descricao,ordem,ativo,principal,nascimento,membresia) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        cat, x.nome, x.nome_exibicao, x.foto_id, x.descricao, i + 1, x.ativo,
        filtro ? Number(i < MAX_PRINCIPAIS) : x.principal, x.nascimento, x.membresia));
      if (filtro) escolha.candidatos.forEach((x) => garantirPessoa(db, novo, x));
    }
  });
  return novo;
}

export function pendencias(db, id) {
  const cats = categoriasDe(db, id);
  if (!cats.length) return ['Cadastre ao menos uma categoria.'];
  return cats.filter((c) => !db.um('SELECT 1 FROM candidatos WHERE categoria_id=? AND ativo=1', c.id))
    .map((c) => `A categoria "${c.nome}" não tem candidato ativo.`);
}

const ACOES = {
  preparar: { de: ['rascunho'], para: 'aguardando', completa: true },
  reabrir: { de: ['aguardando'], para: 'rascunho' },
  iniciar: { de: ['rascunho', 'aguardando'], para: 'andamento', completa: true },
  pausar: { de: ['andamento'], para: 'pausada' },
  retomar: { de: ['pausada'], para: 'andamento' },
  arquivar: { de: ['encerrada'], para: 'arquivada' },
  desarquivar: { de: ['arquivada'], para: 'encerrada' }
};

export function mudarStatus(db, id, acao) {
  const regra = Object.hasOwn(ACOES, acao) ? ACOES[acao] : null;
  exigir(regra, 'Ação inválida.');
  const v = votacao(db, id);
  exigir(regra.de.includes(v.status), 'Ação não permitida na situação atual da votação.', 409);
  if (regra.completa) {
    const p = pendencias(db, id);
    exigir(!p.length, p.join(' '), 409);
  }
  if (acao === 'iniciar') {
    exigir(!votacaoAtiva(db), 'Já existe outra votação em andamento.', 409);
    db.exec('UPDATE votacoes SET status=?, iniciada_em=? WHERE id=?', regra.para, Date.now(), id);
  } else db.exec('UPDATE votacoes SET status=? WHERE id=?', regra.para, id);
}

export function criarCategoria(db, votacaoId, d) {
  editavel(db, votacaoId);
  const nome = texto(d.nome, 'Nome da categoria');
  const ordem = db.um('SELECT COALESCE(MAX(ordem),0)+1 n FROM categorias WHERE votacao_id=?', votacaoId).n;
  return Number(db.exec('INSERT INTO categorias (votacao_id,nome,ordem,vagas,max_escolhas) VALUES (?,?,?,?,?)',
    votacaoId, nome, ordem, inteiro(d.vagas ?? 1, 'Vagas', { min: 1, max: 20 }),
    inteiro(d.max_escolhas ?? escolhasPadrao(nome), 'Votos por eleitor', { min: 1, max: 20 })).lastInsertRowid);
}

export function categoria(db, id) {
  const c = db.um('SELECT * FROM categorias WHERE id=?', id);
  exigir(c, 'Categoria não encontrada.', 404);
  return c;
}

export function editarCategoria(db, id, d) {
  const c = categoria(db, id);
  editavel(db, c.votacao_id);
  db.exec('UPDATE categorias SET nome=?, vagas=?, max_escolhas=? WHERE id=?', texto(d.nome ?? c.nome, 'Nome da categoria'),
    inteiro(d.vagas ?? c.vagas, 'Vagas', { min: 1, max: 20 }),
    inteiro(d.max_escolhas ?? c.max_escolhas, 'Votos por eleitor', { min: 1, max: 20 }), id);
}

export function excluirCategoria(db, id) {
  const c = categoria(db, id);
  exigir(votacao(db, c.votacao_id).status === 'rascunho', 'Categorias só podem ser excluídas em rascunho.', 409);
  db.exec('DELETE FROM categorias WHERE id=?', id);
}

function ordenar(db, tabela, atuais, ids) {
  exigir(Array.isArray(ids) && ids.length === atuais.length && atuais.every((a) => ids.includes(a.id)), 'Ordem inválida.');
  db.tx(() => ids.forEach((id, i) => db.exec(`UPDATE ${tabela} SET ordem=? WHERE id=?`, i + 1, id)));
}

export function ordenarCategorias(db, votacaoId, ids) {
  editavel(db, votacaoId);
  ordenar(db, 'categorias', categoriasDe(db, votacaoId), ids);
}

export function ordenarCandidatos(db, categoriaId, ids) {
  editavel(db, categoria(db, categoriaId).votacao_id);
  ordenar(db, 'candidatos', candidatosDe(db, categoriaId), ids);
}

function camposCandidato(db, cat, d, id = 0) {
  const v = editavel(db, cat.votacao_id);
  const nome = texto(d.nome, 'Nome completo');
  const ativo = d.ativo === false || d.ativo === 0 ? 0 : 1;
  const outros = db.um('SELECT COUNT(*) n FROM candidatos WHERE categoria_id=? AND principal=1 AND ativo=1 AND id<>?', cat.id, id).n;
  let principal = d.principal === undefined ? Number(outros < MAX_PRINCIPAIS) : Number(Boolean(d.principal));
  exigir(!(principal && ativo && outros >= MAX_PRINCIPAIS), `Cada categoria aceita até ${MAX_PRINCIPAIS} candidatos principais. Mova um deles para "Outros".`);
  const nomes = db.todos(`SELECT x.id, x.nome, x.categoria_id FROM candidatos x JOIN categorias c ON c.id=x.categoria_id
    WHERE c.votacao_id=? AND x.id<>?`, v.id, id).filter((x) => normalizar(x.nome) === normalizar(nome));
  exigir(!nomes.some((x) => x.categoria_id === cat.id), 'Esta pessoa já está cadastrada nesta categoria.', 409);
  exigir(v.permite_multiplos || !nomes.length, 'Esta votação não permite a mesma pessoa em cargos diferentes.', 409);
  return [
    nome,
    texto(d.nome_exibicao || nome, 'Nome de exibição', { max: 60 }),
    imagemExistente(db, d.foto_id),
    texto(d.descricao, 'Descrição', { max: 500, opcional: true }),
    ativo,
    principal,
    dataISO(d.nascimento, 'Data de nascimento', { opcional: true }),
    dataISO(d.membresia, 'Membro desde', { opcional: true })
  ];
}

export function criarCandidato(db, categoriaId, d) {
  const cat = categoria(db, categoriaId);
  const campos = camposCandidato(db, cat, d);
  const ordem = db.um('SELECT COALESCE(MAX(ordem),0)+1 n FROM candidatos WHERE categoria_id=?', categoriaId).n;
  const id = Number(db.exec(`INSERT INTO candidatos (nome,nome_exibicao,foto_id,descricao,ativo,principal,nascimento,membresia,categoria_id,ordem)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, ...campos, categoriaId, ordem).lastInsertRowid);
  garantirPessoa(db, cat.votacao_id, { nome: campos[0], nome_exibicao: campos[1], foto_id: campos[2], descricao: campos[3], nascimento: campos[6], membresia: campos[7] });
  return id;
}

function garantirPessoa(db, votacaoId, x) {
  const chave = normalizar(x.nome);
  if (db.todos('SELECT nome FROM pessoas WHERE votacao_id=?', votacaoId).some((p) => normalizar(p.nome) === chave)) return;
  db.exec(`INSERT INTO pessoas (votacao_id,nome,nome_exibicao,foto_id,descricao,nascimento,membresia,criada_em) VALUES (?,?,?,?,?,?,?,?)`,
    votacaoId, x.nome, x.nome_exibicao, x.foto_id ?? null, x.descricao ?? '', x.nascimento ?? null, x.membresia ?? null, Date.now());
}

function pessoa(db, id) {
  const p = db.um('SELECT * FROM pessoas WHERE id=?', id);
  exigir(p, 'Pessoa não encontrada.', 404);
  return p;
}

function camposPessoa(db, votacaoId, d, id = 0) {
  const nome = texto(d.nome, 'Nome completo');
  exigir(!db.todos('SELECT nome FROM pessoas WHERE votacao_id=? AND id<>?', votacaoId, id).some((p) => normalizar(p.nome) === normalizar(nome)),
    'Já existe uma pessoa com este nome.', 409);
  return [nome, texto(d.nome_exibicao || nome, 'Nome de exibição', { max: 60 }), imagemExistente(db, d.foto_id),
    texto(d.descricao, 'Descrição', { max: 500, opcional: true }),
    dataISO(d.nascimento, 'Data de nascimento', { opcional: true }), dataISO(d.membresia, 'Membro desde', { opcional: true })];
}

const candidatosDaPessoa = (db, p) => db.todos('SELECT x.id, x.nome FROM candidatos x JOIN categorias c ON c.id=x.categoria_id WHERE c.votacao_id=?', p.votacao_id)
  .filter((x) => normalizar(x.nome) === normalizar(p.nome)).map((x) => x.id);

export function criarPessoa(db, votacaoId, d) {
  editavel(db, votacaoId);
  return Number(db.exec(`INSERT INTO pessoas (votacao_id,nome,nome_exibicao,foto_id,descricao,nascimento,membresia,criada_em) VALUES (?,?,?,?,?,?,?,?)`,
    votacaoId, ...camposPessoa(db, votacaoId, d), Date.now()).lastInsertRowid);
}

// Uma pessoa por linha: "Nome completo" ou "Nome completo;Nome de exibição".
export function criarPessoas(db, votacaoId, lista) {
  editavel(db, votacaoId);
  const linhas = String(lista ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  exigir(linhas.length > 0 && linhas.length <= 300, 'Informe de 1 a 300 nomes, um por linha.');
  let novos = 0;
  db.tx(() => {
    const existentes = new Set(db.todos('SELECT nome FROM pessoas WHERE votacao_id=?', votacaoId).map((p) => normalizar(p.nome)));
    for (const linha of linhas) {
      const [bruto, exibicao] = linha.split(';');
      const nome = texto(bruto, 'Nome completo');
      if (existentes.has(normalizar(nome))) continue;
      existentes.add(normalizar(nome));
      db.exec('INSERT INTO pessoas (votacao_id,nome,nome_exibicao,descricao,criada_em) VALUES (?,?,?,?,?)',
        votacaoId, nome, texto(exibicao || nome, 'Nome de exibição', { max: 60 }), '', Date.now());
      novos++;
    }
  });
  return { novos, ignorados: linhas.length - novos };
}

export function editarPessoa(db, id, d) {
  const p = pessoa(db, id);
  editavel(db, p.votacao_id);
  const campos = camposPessoa(db, p.votacao_id, { ...p, ...d }, id);
  db.tx(() => {
    const candidatos = candidatosDaPessoa(db, p);
    db.exec('UPDATE pessoas SET nome=?,nome_exibicao=?,foto_id=?,descricao=?,nascimento=?,membresia=? WHERE id=?', ...campos, id);
    for (const c of candidatos) db.exec('UPDATE candidatos SET nome=?,nome_exibicao=?,foto_id=?,descricao=?,nascimento=?,membresia=? WHERE id=?', ...campos, c);
  });
}

export function excluirPessoa(db, id) {
  const p = pessoa(db, id);
  editavel(db, p.votacao_id);
  db.tx(() => {
    for (const c of candidatosDaPessoa(db, p)) db.exec('DELETE FROM candidatos WHERE id=?', c);
    db.exec('DELETE FROM pessoas WHERE id=?', id);
  });
}

// Arrastar a pessoa para um cargo.
export function atribuirPessoa(db, id, categoriaId) {
  const p = pessoa(db, id);
  exigir(categoria(db, categoriaId).votacao_id === p.votacao_id, 'Cargo de outra votação.');
  return criarCandidato(db, categoriaId, p);
}

// Arrastar um candidato de um cargo para outro.
export function moverCandidato(db, id, categoriaId) {
  const x = candidato(db, id);
  const destino = categoria(db, categoriaId);
  exigir(categoria(db, x.categoria_id).votacao_id === destino.votacao_id, 'Cargo de outra votação.');
  if (destino.id === x.categoria_id) return id;
  editavel(db, destino.votacao_id);
  return db.tx(() => {
    db.exec('DELETE FROM candidatos WHERE id=?', id);
    return criarCandidato(db, destino.id, { ...x, principal: undefined });
  });
}

function candidato(db, id) {
  const x = db.um('SELECT * FROM candidatos WHERE id=?', id);
  exigir(x, 'Candidato não encontrado.', 404);
  return x;
}

export function editarCandidato(db, id, d) {
  const x = candidato(db, id);
  const campos = camposCandidato(db, categoria(db, x.categoria_id), { ...x, ...d }, id);
  db.exec('UPDATE candidatos SET nome=?,nome_exibicao=?,foto_id=?,descricao=?,ativo=?,principal=?,nascimento=?,membresia=? WHERE id=?', ...campos, id);
}

export function excluirCandidato(db, id) {
  editavel(db, categoria(db, candidato(db, id).categoria_id).votacao_id);
  db.exec('DELETE FROM candidatos WHERE id=?', id);
}

export function listarParticipantes(db, votacaoId) {
  return db.todos(`SELECT p.id, p.nome, p.documento, p.presente_em,
      COALESCE((SELECT a.status FROM autorizacoes a WHERE a.participante_id=p.id AND a.status<>'revogada'), 'sem') situacao
    FROM participantes p WHERE p.votacao_id=? ORDER BY p.nome COLLATE NOCASE`, votacaoId);
}

function aberta(db, votacaoId) {
  const v = votacao(db, votacaoId);
  exigir(!['encerrada', 'arquivada'].includes(v.status), 'A votação já foi encerrada.', 409);
  return v;
}

export function adicionarParticipantes(db, votacaoId, lista) {
  aberta(db, votacaoId);
  const linhas = String(lista ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  exigir(linhas.length > 0 && linhas.length <= 5000, 'Informe de 1 a 5000 participantes, um por linha.');
  let novos = 0;
  db.tx(() => {
    for (const linha of linhas) {
      const [nome, documento = ''] = linha.split(';');
      novos += Number(db.exec('INSERT OR IGNORE INTO participantes (votacao_id,nome,documento) VALUES (?,?,?)',
        votacaoId, texto(nome, 'Nome do participante'), texto(documento, 'Documento', { max: 40, opcional: true })).changes);
    }
  });
  return { novos, ignorados: linhas.length - novos };
}

export function participante(db, id) {
  const p = db.um('SELECT * FROM participantes WHERE id=?', id);
  exigir(p, 'Participante não encontrado.', 404);
  return p;
}

export function marcarPresenca(db, id, presente) {
  const p = participante(db, id);
  aberta(db, p.votacao_id);
  db.exec('UPDATE participantes SET presente_em=? WHERE id=?', presente ? Date.now() : null, id);
}

export function excluirParticipante(db, id) {
  const p = participante(db, id);
  aberta(db, p.votacao_id);
  exigir(!db.um("SELECT 1 FROM autorizacoes WHERE participante_id=? AND status IN ('em_uso','utilizada')", id),
    'Participante com sessão aberta ou voto concluído não pode ser excluído.', 409);
  db.tx(() => {
    db.exec('DELETE FROM autorizacoes WHERE participante_id=?', id);
    db.exec('DELETE FROM participantes WHERE id=?', id);
  });
}

export function anonimizarParticipantes(db, votacaoId) {
  exigir(['encerrada', 'arquivada'].includes(votacao(db, votacaoId).status), 'Disponível somente após o encerramento.', 409);
  return Number(db.exec("UPDATE participantes SET nome='Participante removido #' || id, documento='' WHERE votacao_id=?", votacaoId).changes);
}
