import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { cifrar, decifrar, exigir, hmac, inteiro } from '../seguranca.js';
import { candidatosDe, categoriasDe, participante, votacao, votacaoAtiva } from './cadastro.js';

const ABERTA = ['autorizada', 'andamento', 'interrompida'];
const SEM_SINAL = 25000;
const ID_APARELHO = /^[0-9a-f-]{36}$/;
const novoCodigo = () => String(randomInt(0, 1e6)).padStart(6, '0');
const hashCodigo = (ctx, votacaoId, codigo) => hmac(ctx.chave, `codigo|${votacaoId}|${codigo}`);
const avisar = (ctx) => ctx.canal.emitir('sessoes', ['admin', 'urna']);

function emAndamento(ctx) {
  const v = votacaoAtiva(ctx.db);
  exigir(v, 'Não há votação em andamento.', 409);
  exigir(v.status === 'andamento', 'A votação está pausada. Aguarde.', 409);
  return v;
}

function urna(ctx, id) {
  const u = ctx.db.um('SELECT * FROM urnas WHERE id=? AND ativa=1', id);
  exigir(u, 'Urna não encontrada.', 404);
  return u;
}

const sessaoDaUrna = (ctx, urnaId) =>
  ctx.db.um("SELECT * FROM sessoes WHERE urna_id=? AND status IN ('autorizada','andamento','interrompida')", urnaId) ?? null;

const online = (u) => Date.now() - (u.ultimo_contato ?? 0) < SEM_SINAL;

// Qualquer aparelho vira urna: o id fica em cookie e o IP é o reserva para retomar a sessão se o cookie se perder.
export function identificarAparelho(ctx, id, ip) {
  const agora = Date.now();
  let u = ID_APARELHO.test(id ?? '') ? ctx.db.um('SELECT * FROM urnas WHERE aparelho=? AND ativa=1', id) : null;
  if (!u) {
    const livres = ctx.db.todos('SELECT * FROM urnas WHERE ip=? AND ativa=1 AND aparelho IS NOT NULL', ip).filter((x) => !online(x));
    const comSessao = livres.filter((x) => sessaoDaUrna(ctx, x.id));
    u = (comSessao.length === 1 ? comSessao : livres.length === 1 ? livres : [])[0] ?? null;
  }
  if (u) {
    if (u.ip !== ip) ctx.db.exec('UPDATE urnas SET ip=? WHERE id=?', ip, u.id);
    return { ...u, ip };
  }
  ctx.limitar(`registro|${ip}`, 20);
  const aparelho = randomUUID();
  const { lastInsertRowid } = ctx.db.exec(
    "INSERT INTO urnas (nome,aparelho,ip,ultimo_contato) VALUES ('Aparelho '||(SELECT COALESCE(MAX(id),0)+1 FROM urnas),?,?,?)",
    aparelho, ip, agora);
  avisar(ctx);
  return ctx.db.um('SELECT * FROM urnas WHERE id=?', lastInsertRowid);
}

export function listarUrnas(ctx) {
  return ctx.db.todos('SELECT * FROM urnas WHERE ativa=1 ORDER BY nome').map((u) => {
    const s = sessaoDaUrna(ctx, u.id);
    return {
      id: u.id, nome: u.nome, ip: u.ip, online: online(u),
      sessao: s ? { id: s.id, codigo: s.codigo, status: s.status } : null
    };
  });
}

export function desativarUrna(ctx, id) {
  urna(ctx, id);
  exigir(!sessaoDaUrna(ctx, id), 'Cancele ou transfira a sessão aberta antes de remover o aparelho.', 409);
  ctx.db.exec('UPDATE urnas SET ativa=0, aparelho=NULL, token_hash=NULL WHERE id=?', id);
  avisar(ctx);
}

function inserirAutorizacao(ctx, votacaoId, participanteId, status, sessaoId = null) {
  for (;;) {
    const codigo = novoCodigo();
    const hash = hashCodigo(ctx, votacaoId, codigo);
    if (ctx.db.um('SELECT 1 FROM autorizacoes WHERE votacao_id=? AND codigo_hash=?', votacaoId, hash)) continue;
    ctx.db.exec('INSERT INTO autorizacoes (votacao_id,participante_id,codigo_hash,status,sessao_id) VALUES (?,?,?,?,?)',
      votacaoId, participanteId, hash, status, sessaoId);
    return codigo;
  }
}

function liberarParticipante(ctx, v, participanteId) {
  if (!participanteId) {
    const cadastrados = ctx.db.um('SELECT COUNT(*) n FROM participantes WHERE votacao_id=?', v.id).n;
    exigir(v.autorizacao_avulsa || !cadastrados, 'Selecione um participante habilitado.');
    return null;
  }
  const p = participante(ctx.db, participanteId);
  exigir(p.votacao_id === v.id, 'Participante não pertence a esta votação.');
  const a = ctx.db.um("SELECT * FROM autorizacoes WHERE participante_id=? AND status<>'revogada'", p.id);
  if (a) {
    exigir(a.status !== 'utilizada', 'Este participante já concluiu a votação.', 409);
    exigir(a.status !== 'em_uso', 'Este participante já tem uma sessão aberta.', 409);
    ctx.db.exec("UPDATE autorizacoes SET status='revogada' WHERE id=?", a.id);
  }
  return p;
}

const presenca = (ctx, id) => ctx.db.exec('UPDATE participantes SET presente_em=COALESCE(presente_em,?) WHERE id=?', Date.now(), id);

export function emitirCodigos(ctx, votacaoId, { participante_id, todos, quantidade }) {
  const v = votacao(ctx.db, votacaoId);
  exigir(['aguardando', 'andamento', 'pausada'].includes(v.status), 'Prepare ou inicie a votação para gerar códigos.', 409);
  const saida = ctx.db.tx(() => {
    if (participante_id) {
      const p = liberarParticipante(ctx, v, participante_id);
      presenca(ctx, p.id);
      return [{ participante: p.nome, codigo: inserirAutorizacao(ctx, v.id, p.id, 'ativa') }];
    }
    if (todos) {
      return ctx.db.todos(`SELECT * FROM participantes p WHERE votacao_id=? AND NOT EXISTS
          (SELECT 1 FROM autorizacoes a WHERE a.participante_id=p.id AND a.status<>'revogada') ORDER BY nome`, v.id)
        .map((p) => ({ participante: p.nome, codigo: inserirAutorizacao(ctx, v.id, p.id, 'ativa') }));
    }
    liberarParticipante(ctx, v, null);
    const n = inteiro(quantidade ?? 1, 'Quantidade', { min: 1, max: 200 });
    return Array.from({ length: n }, () => ({ participante: null, codigo: inserirAutorizacao(ctx, v.id, null, 'ativa') }));
  });
  avisar(ctx);
  return saida;
}

function novaSessao(ctx, v, urnaId, status) {
  const id = randomUUID();
  const n = ctx.db.um('SELECT COUNT(*)+1 n FROM sessoes WHERE votacao_id=?', v.id).n;
  const agora = Date.now();
  const iniciada = status === 'andamento' ? agora : null;
  const codigo = `S-${String(n).padStart(4, '0')}`;
  ctx.db.exec('INSERT INTO sessoes (id,codigo,votacao_id,urna_id,status,autorizada_em,iniciada_em,ultimo_contato) VALUES (?,?,?,?,?,?,?,?)',
    id, codigo, v.id, urnaId, status, agora, iniciada, agora);
  return { id, codigo };
}

export function autorizarNaUrna(ctx, { urna_id, participante_id }) {
  const v = emAndamento(ctx);
  const u = urna(ctx, urna_id);
  const s = ctx.db.tx(() => {
    exigir(!sessaoDaUrna(ctx, u.id), 'Esta urna já tem uma sessão aberta.', 409);
    const p = liberarParticipante(ctx, v, participante_id || null);
    if (p) presenca(ctx, p.id);
    const nova = novaSessao(ctx, v, u.id, 'autorizada');
    inserirAutorizacao(ctx, v.id, p?.id ?? null, 'em_uso', nova.id);
    return nova;
  });
  avisar(ctx);
  return s;
}

export function entrarComCodigo(ctx, u, codigo) {
  const v = emAndamento(ctx);
  const limpo = String(codigo ?? '').replace(/\D/g, '');
  exigir(limpo.length === 6, 'Digite o código de 6 números.');
  ctx.db.tx(() => {
    exigir(!sessaoDaUrna(ctx, u.id), 'Há uma sessão pendente nesta urna. Chame o mesário.', 409);
    const a = ctx.db.um('SELECT * FROM autorizacoes WHERE votacao_id=? AND codigo_hash=?', v.id, hashCodigo(ctx, v.id, limpo));
    exigir(a, 'Código inválido. Confira com o mesário.', 400);
    exigir(a.status !== 'utilizada', 'Este código já foi utilizado.', 409);
    exigir(a.status !== 'em_uso', 'Este código está em uso em outra sessão.', 409);
    exigir(a.status === 'ativa', 'Este código foi cancelado. Solicite um novo.', 409);
    const s = novaSessao(ctx, v, u.id, 'andamento');
    ctx.db.exec("UPDATE autorizacoes SET status='em_uso', sessao_id=? WHERE id=?", s.id, a.id);
    if (a.participante_id) presenca(ctx, a.participante_id);
  });
  avisar(ctx);
}

// Inicia pela própria urna, sem liberação. Devolve o código somente quando cria uma sessão.
export function iniciarSessao(ctx, u) {
  const v = emAndamento(ctx);
  const s = sessaoDaUrna(ctx, u.id);
  let criada = null;
  if (!s) {
    criada = ctx.db.tx(() => novaSessao(ctx, v, u.id, 'andamento')).codigo;
  } else if (s.status === 'autorizada') {
    const agora = Date.now();
    ctx.db.exec("UPDATE sessoes SET status='andamento', iniciada_em=?, ultimo_contato=? WHERE id=?", agora, agora, s.id);
  } else return null;
  avisar(ctx);
  return criada;
}

// Recomeça a sessão aberta deste aparelho: descarta as escolhas ainda não contabilizadas.
export function reiniciarSessao(ctx, u) {
  const v = emAndamento(ctx);
  const s = sessaoDaUrna(ctx, u.id);
  exigir(s, 'Não há sessão aberta neste aparelho.', 409);
  exigir(s.votacao_id === v.id, 'Sessão de outra votação.', 409);
  const agora = Date.now();
  ctx.db.tx(() => {
    ctx.db.exec('DELETE FROM escolhas_temporarias WHERE sessao_id=?', s.id);
    ctx.db.exec("UPDATE sessoes SET status='andamento', feitas=0, iniciada_em=?, ultimo_voto_em=NULL, ultimo_contato=? WHERE id=?",
      agora, agora, s.id);
  });
  avisar(ctx);
}

export function estadoUrna(ctx, u) {
  const v = votacaoAtiva(ctx.db)
    ?? ctx.db.um("SELECT * FROM votacoes WHERE status IN ('aguardando','encerrada') ORDER BY (status='aguardando') DESC, COALESCE(encerrada_em,criada_em) DESC LIMIT 1")
    ?? null;
  const logoGeral = ctx.db.um("SELECT valor FROM configuracoes WHERE chave='logo_id'")?.valor ?? null;
  const s = sessaoDaUrna(ctx, u.id);
  let sessao = null;
  if (s) {
    const cats = categoriasDe(ctx.db, s.votacao_id);
    const atual = s.status === 'autorizada' ? null : cats[s.feitas];
    sessao = {
      id: s.id, codigo: s.codigo, status: s.status, feitas: s.feitas, total: cats.length,
      // Somente a categoria atual é enviada à urna.
      categoria: atual ? {
        id: atual.id, nome: atual.nome, indice: s.feitas, max: atual.max_escolhas,
        candidatos: candidatosDe(ctx.db, atual.id).filter((x) => x.ativo)
          .map((x) => ({ id: x.id, nome: x.nome, nome_exibicao: x.nome_exibicao, foto_id: x.foto_id, principal: x.principal }))
      } : null
    };
  }
  return {
    urna: { id: u.id, nome: u.nome },
    logo_id: v?.logo_id ?? logoGeral,
    votacao: v ? { id: v.id, nome: v.nome, igreja: v.igreja, status: v.status } : null,
    sessao
  };
}

function concluir(ctx, s, categorias) {
  const temporarias = ctx.db.todos('SELECT categoria_id, cifra FROM escolhas_temporarias WHERE sessao_id=?', s.id);
  exigir(temporarias.length === categorias.length, 'A sessão está incompleta.', 409);
  const embaralhadas = temporarias
    .flatMap((t) => decifrar(ctx.chave, t.cifra, `${s.id}|${t.categoria_id}`).split(',')
      .map((candidato) => [randomBytes(16), t.categoria_id, Number(candidato)]))
    .sort((a, b) => Buffer.compare(a[0], b[0]));
  for (const [id, categoriaId, candidatoId] of embaralhadas) {
    exigir(ctx.db.um('SELECT 1 FROM candidatos WHERE id=? AND categoria_id=? AND ativo=1', candidatoId, categoriaId), 'Escolha inválida.', 409);
    ctx.db.exec('INSERT INTO votos VALUES (?,?,?,?)', id, s.votacao_id, categoriaId, candidatoId);
  }
  ctx.db.exec('DELETE FROM escolhas_temporarias WHERE sessao_id=?', s.id);
  ctx.db.exec("UPDATE autorizacoes SET status='utilizada', sessao_id=NULL WHERE sessao_id=?", s.id);
  const agora = Date.now();
  ctx.db.exec("UPDATE sessoes SET status='concluida', feitas=?, encerrada_em=?, ultimo_voto_em=?, ultimo_contato=? WHERE id=?",
    categorias.length, agora, agora, agora, s.id);
}

export function votar(ctx, u, { sessao, categoria, candidato, candidatos }) {
  const escolhidos = [...new Set(Array.isArray(candidatos) ? candidatos : [candidato])].sort((a, b) => a - b);
  const resposta = ctx.db.tx(() => {
    const s = ctx.db.um('SELECT * FROM sessoes WHERE id=?', String(sessao ?? ''));
    exigir(s && s.urna_id === u.id, 'Sessão não encontrada nesta urna.', 404);
    if (s.status === 'concluida') return { concluida: true, repetido: true };
    exigir(['andamento', 'interrompida'].includes(s.status), 'Esta sessão não está ativa.', 409);
    const v = emAndamento(ctx);
    exigir(v.id === s.votacao_id, 'Sessão de outra votação.', 409);

    const categorias = categoriasDe(ctx.db, v.id);
    const indice = categorias.findIndex((c) => c.id === categoria);
    exigir(indice >= 0, 'Categoria inválida.');
    const contexto = `${s.id}|${categoria}`;
    const anterior = ctx.db.um('SELECT cifra FROM escolhas_temporarias WHERE sessao_id=? AND categoria_id=?', s.id, categoria);
    if (anterior) {
      exigir(decifrar(ctx.chave, anterior.cifra, contexto) === escolhidos.join(','), 'O voto desta categoria já foi confirmado e não pode ser alterado.', 409);
      return { concluida: false, repetido: true };
    }
    exigir(indice === s.feitas, 'Não é permitido pular categorias.', 409);
    const max = categorias[indice].max_escolhas;
    exigir(escolhidos.length >= 1 && escolhidos.length <= max, max > 1 ? `Escolha de 1 a ${max} candidatos.` : 'Escolha um candidato.');
    exigir(escolhidos.every((c) => Number.isInteger(c) && ctx.db.um('SELECT 1 FROM candidatos WHERE id=? AND categoria_id=? AND ativo=1', c, categoria)),
      'Candidato inválido para esta categoria.');
    const agora = Date.now();
    exigir(agora - (s.ultimo_voto_em ?? s.iniciada_em) >= ctx.config.intervaloMinimoMs, 'Confirmação rápida demais. Segure o botão por 2 segundos.', 429);

    ctx.db.exec('INSERT INTO escolhas_temporarias VALUES (?,?,?)', s.id, categoria, cifrar(ctx.chave, escolhidos.join(','), contexto));
    if (indice + 1 === categorias.length) {
      concluir(ctx, s, categorias);
      return { concluida: true };
    }
    ctx.db.exec("UPDATE sessoes SET status='andamento', feitas=?, ultimo_voto_em=?, ultimo_contato=? WHERE id=?", indice + 1, agora, agora, s.id);
    return { concluida: false };
  });
  avisar(ctx);
  return resposta;
}

export function pulsar(ctx, u) {
  const agora = Date.now();
  ctx.db.exec('UPDATE urnas SET ultimo_contato=? WHERE id=?', agora, u.id);
  const s = sessaoDaUrna(ctx, u.id);
  if (!s || s.status === 'autorizada') return;
  const voltou = s.status === 'interrompida';
  ctx.db.exec("UPDATE sessoes SET status='andamento', ultimo_contato=? WHERE id=?", agora, s.id);
  if (voltou) avisar(ctx);
}

export function varrerInterrompidas(ctx) {
  const n = ctx.db.exec("UPDATE sessoes SET status='interrompida', interrupcoes=interrupcoes+1 WHERE status='andamento' AND ultimo_contato<?",
    Date.now() - ctx.config.semSinalMs).changes;
  if (n) avisar(ctx);
}

function sessaoAberta(ctx, id) {
  const s = ctx.db.um('SELECT * FROM sessoes WHERE id=?', id);
  exigir(s, 'Sessão não encontrada.', 404);
  exigir(ABERTA.includes(s.status), 'Sessões concluídas ou canceladas não podem ser alteradas.', 409);
  return s;
}

export function cancelarSessao(ctx, id) {
  const s = ctx.db.tx(() => {
    const aberta = sessaoAberta(ctx, id);
    ctx.db.exec('DELETE FROM escolhas_temporarias WHERE sessao_id=?', id);
    ctx.db.exec("UPDATE autorizacoes SET status='revogada', sessao_id=NULL WHERE sessao_id=?", id);
    ctx.db.exec("UPDATE sessoes SET status='cancelada', encerrada_em=? WHERE id=?", Date.now(), id);
    return aberta;
  });
  avisar(ctx);
  return s;
}

export function transferirSessao(ctx, id, urnaId) {
  const destino = urna(ctx, urnaId);
  const s = ctx.db.tx(() => {
    const aberta = sessaoAberta(ctx, id);
    exigir(!sessaoDaUrna(ctx, destino.id), 'A urna de destino já tem uma sessão aberta.', 409);
    ctx.db.exec('UPDATE sessoes SET urna_id=?, status=?, ultimo_contato=? WHERE id=?',
      destino.id, aberta.status === 'autorizada' ? 'autorizada' : 'interrompida', Date.now(), id);
    return aberta;
  });
  avisar(ctx);
  return { codigo: s.codigo, urna: destino.nome };
}

export function listarSessoes(ctx, votacaoId) {
  const total = categoriasDe(ctx.db, votacaoId).length;
  return ctx.db.todos(`SELECT s.id, s.codigo, s.status, s.autorizada_em, s.iniciada_em, s.encerrada_em, s.feitas, u.nome urna
      FROM sessoes s LEFT JOIN urnas u ON u.id=s.urna_id WHERE s.votacao_id=? ORDER BY s.autorizada_em DESC, s.codigo DESC`, votacaoId)
    .map((s) => ({ ...s, total, duracao: s.iniciada_em && s.encerrada_em ? s.encerrada_em - s.iniciada_em : null }));
}
