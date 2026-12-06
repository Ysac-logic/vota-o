import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { nomeBackup } from '../db.js';
import { conferirSenha, exigir, hmac, sha256 } from '../seguranca.js';
import { CRITERIOS, candidatosDe, categoriasDe, duplicarVotacao, votacao } from './cadastro.js';

const FECHADA = ['encerrada', 'arquivada'];

export const fazerBackup = (ctx, motivo) =>
  ctx.db.backup(path.join(ctx.config.dirDados, 'backups', nomeBackup(motivo)));

function estatisticas(db, v) {
  const s = db.um(`SELECT COUNT(iniciada_em) iniciadas,
      COALESCE(SUM(status='concluida'),0) concluidas, COALESCE(SUM(status='andamento'),0) andamento,
      COALESCE(SUM(status='autorizada'),0) autorizadas, COALESCE(SUM(status='cancelada'),0) canceladas,
      COALESCE(SUM(status='interrompida'),0) interrompidas, COALESCE(SUM(interrupcoes>0),0) comInterrupcao,
      AVG(CASE WHEN status='concluida' THEN encerrada_em-iniciada_em END) mediaMs
    FROM sessoes WHERE votacao_id=?`, v.id);
  return {
    ...s,
    mediaMs: s.mediaMs === null ? null : Math.round(s.mediaMs),
    participantes: s.concluidas,
    votos: db.um('SELECT COUNT(*) n FROM votos WHERE votacao_id=?', v.id).n,
    categorias: categoriasDe(db, v.id).length,
    candidatos: db.um('SELECT COUNT(*) n FROM candidatos x JOIN categorias c ON c.id=x.categoria_id WHERE c.votacao_id=? AND x.ativo=1', v.id).n,
    habilitados: db.um('SELECT COUNT(*) n FROM participantes WHERE votacao_id=?', v.id).n,
    presentes: db.um('SELECT COUNT(presente_em) n FROM participantes WHERE votacao_id=?', v.id).n,
    previstos: v.previstos,
    percentualConcluidas: s.iniciadas ? Math.round((s.concluidas / s.iniciadas) * 1000) / 10 : 0,
    duracaoMs: v.iniciada_em ? (v.encerrada_em ?? Date.now()) - v.iniciada_em : null
  };
}

// Indicadores agregados: nunca inclui contagem por candidato.
export function painel(ctx, id) {
  const v = votacao(ctx.db, id);
  return {
    votacao: v,
    estatisticas: estatisticas(ctx.db, v),
    porCategoria: ctx.db.todos(`SELECT c.id, c.nome, COUNT(x.id) votos FROM categorias c
      LEFT JOIN votos x ON x.votacao_id=c.votacao_id AND x.categoria_id=c.id WHERE c.votacao_id=? GROUP BY c.id ORDER BY c.ordem, c.id`, id),
    agora: Date.now()
  };
}

export function classificar(candidatos, vagas, criterios = []) {
  const lista = [...candidatos].sort((a, b) => b.votos - a.votos || a.ordem - b.ordem);
  const total = lista.reduce((n, c) => n + c.votos, 0);
  lista.forEach((c, i) => {
    c.posicao = i && lista[i - 1].votos === c.votos ? lista[i - 1].posicao : i + 1;
    c.percentual = total ? Math.round((c.votos / total) * 10000) / 100 : 0;
    c.situacao = 'nao_eleito';
    c.desempate = null;
  });
  const corte = lista[vagas - 1]?.votos ?? 0;
  const disputa = lista.length > vagas && corte > 0 && lista[vagas].votos === corte;
  if (!disputa) {
    lista.slice(0, vagas).filter((c) => c.votos > 0).forEach((c) => (c.situacao = 'eleito'));
    return { lista, total, empate: false };
  }

  const acima = lista.filter((c) => c.votos > corte);
  acima.forEach((c) => (c.situacao = 'eleito'));
  let grupo = lista.filter((c) => c.votos === corte);
  let restantes = vagas - acima.length;
  const ordemFinal = [];
  const usados = [];
  for (const criterio of criterios) {
    const campo = criterio === 'idade' ? 'nascimento' : 'membresia';
    if (!grupo.every((c) => c[campo])) continue;
    grupo.sort((a, b) => a[campo].localeCompare(b[campo]));
    usados.push(CRITERIOS[criterio]);
    const limite = grupo[restantes - 1][campo];
    const vencem = grupo.filter((c) => c[campo] < limite);
    const iguais = grupo.filter((c) => c[campo] === limite);
    const perdem = grupo.filter((c) => c[campo] > limite);
    const marcar = (c, situacao) => Object.assign(c, { situacao, desempate: usados.join(' e ') });
    vencem.forEach((c) => marcar(c, 'eleito'));
    perdem.forEach((c) => marcar(c, 'nao_eleito'));
    restantes -= vencem.length;
    ordemFinal.push({ vencem, perdem });
    if (iguais.length <= restantes) {
      iguais.forEach((c) => marcar(c, 'eleito'));
      ordemFinal.push({ vencem: iguais, perdem: [] });
      restantes -= iguais.length;
      grupo = [];
      break;
    }
    grupo = iguais;
  }
  grupo.forEach((c) => (c.situacao = 'empate'));
  const peso = { eleito: 0, empate: 1, nao_eleito: 2 };
  lista.sort((a, b) => b.votos - a.votos || peso[a.situacao] - peso[b.situacao]);
  if (ordemFinal.length) {
    lista.forEach((c, i) => {
      const p = lista[i - 1];
      c.posicao = p && p.votos === c.votos && p.situacao === c.situacao && (c.situacao === 'empate' || !c.desempate) ? p.posicao : i + 1;
    });
  }
  return { lista, total, empate: grupo.length > 0 };
}

function contagem(db, id) {
  return db.todos('SELECT categoria_id, candidato_id, COUNT(*) n FROM votos WHERE votacao_id=? GROUP BY categoria_id, candidato_id ORDER BY categoria_id, candidato_id', id);
}

function apurar(db, v) {
  const votos = new Map(contagem(db, v.id).map((l) => [l.candidato_id, l.n]));
  const categorias = categoriasDe(db, v.id).map((c) => {
    const lista = candidatosDe(db, c.id).filter((x) => x.ativo).map((x) => ({
      id: x.id, nome: x.nome, nome_exibicao: x.nome_exibicao, foto_id: x.foto_id, ordem: x.ordem,
      nascimento: x.nascimento, membresia: x.membresia, votos: votos.get(x.id) ?? 0
    }));
    const r = classificar(lista, c.vagas, v.desempate);
    return {
      id: c.id, nome: c.nome, vagas: c.vagas, total: r.total, empate: r.empate,
      candidatos: r.lista.map(({ nascimento, membresia, ordem, ...x }) => x)
    };
  });
  const logoGeral = db.um("SELECT valor FROM configuracoes WHERE chave='logo_id'")?.valor ?? null;
  return {
    votacao: {
      id: v.id, nome: v.nome, descricao: v.descricao, igreja: v.igreja, local: v.local, data: v.data,
      responsavel: v.responsavel, logo_id: v.logo_id ?? logoGeral, iniciada_em: v.iniciada_em, encerrada_em: v.encerrada_em
    },
    estatisticas: estatisticas(db, v),
    categorias,
    contagem: contagem(db, v.id)
  };
}

export function encerrar(ctx, id, { senha, confirmacao }, usuario) {
  exigir(confirmacao === 'ENCERRAR', 'Digite ENCERRAR para confirmar.');
  exigir(conferirSenha(senha, usuario.senha_hash), 'Senha do administrador incorreta.', 400);
  ctx.db.tx(() => {
    const v = votacao(ctx.db, id);
    exigir(['andamento', 'pausada'].includes(v.status), 'Esta votação não está em andamento.', 409);
    const abertas = ctx.db.um("SELECT COUNT(*) n FROM sessoes WHERE votacao_id=? AND status IN ('autorizada','andamento','interrompida')", id).n;
    exigir(!abertas, `Há ${abertas} sessão(ões) aberta(s). Conclua ou cancele antes de encerrar.`, 409);
    const encerrada = Date.now();
    ctx.db.exec("UPDATE votacoes SET status='encerrada', encerrada_em=? WHERE id=?", encerrada, id);
    ctx.db.exec("UPDATE autorizacoes SET status='revogada' WHERE votacao_id=? AND status='ativa'", id);
    const dados = JSON.stringify(apurar(ctx.db, votacao(ctx.db, id)));
    const hash = sha256(dados);
    ctx.db.exec('INSERT INTO resultados VALUES (?,?,?,?,?)', id, dados, hash, hmac(ctx.chave, hash), encerrada);
  });
  fazerBackup(ctx, 'encerramento');
  ctx.canal.emitir('votacao');
}

function integro(ctx, linha) {
  return sha256(linha.dados) === linha.hash
    && hmac(ctx.chave, linha.hash) === linha.assinatura
    && JSON.stringify(contagem(ctx.db, linha.votacao_id)) === JSON.stringify(JSON.parse(linha.dados).contagem);
}

export function resultado(ctx, id) {
  const v = votacao(ctx.db, id);
  exigir(FECHADA.includes(v.status), 'Os resultados só ficam disponíveis após o encerramento oficial.', 403);
  const linha = ctx.db.um('SELECT * FROM resultados WHERE votacao_id=?', id);
  exigir(linha, 'Apuração não encontrada.', 404);
  const { contagem: _, ...dados } = JSON.parse(linha.dados);
  return { dados, hash: linha.hash, consolidado_em: linha.consolidado_em, integro: integro(ctx, linha) };
}

export const SITUACOES = { eleito: 'Eleito', empate: 'Empate - aguardando desempate', nao_eleito: 'Não eleito' };

export function csv(ctx, id) {
  const { dados } = resultado(ctx, id);
  const celula = (v) => {
    let t = String(v);
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const linhas = [['Categoria', 'Classificação', 'Candidato', 'Votos', 'Percentual', 'Situação', 'Critério de desempate']];
  for (const c of dados.categorias) {
    for (const x of c.candidatos) {
      linhas.push([c.nome, x.posicao, x.nome, x.votos, `${x.percentual.toLocaleString('pt-BR')}%`, SITUACOES[x.situacao], x.desempate ?? '']);
    }
  }
  return `﻿${linhas.map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`;
}

export function criarDesempate(ctx, id) {
  const { dados } = resultado(ctx, id);
  const empatadas = new Map(dados.categorias.filter((c) => c.empate).map((c) => [c.id, c]));
  exigir(empatadas.size, 'Não há empates nesta votação.', 409);
  return duplicarVotacao(ctx.db, id, {
    nome: `Desempate - ${dados.votacao.nome}`.slice(0, 120),
    filtro: (c) => {
      const r = empatadas.get(c.id);
      if (!r) return null;
      const ids = new Set(r.candidatos.filter((x) => x.situacao === 'empate').map((x) => x.id));
      return {
        vagas: Math.max(1, c.vagas - r.candidatos.filter((x) => x.situacao === 'eleito').length),
        candidatos: c.candidatos.filter((x) => ids.has(x.id))
      };
    }
  });
}

export function emitirRelatorio(ctx, id, usuario) {
  const r = resultado(ctx, id);
  const agora = Date.now();
  const rel = `REL-${new Date(agora).getFullYear()}-${randomBytes(4).toString('hex').toUpperCase()}`;
  const verificacao = hmac(ctx.chave, `${rel}|${r.hash}|${agora}`).slice(0, 20).toUpperCase().match(/.{4}/g).join('-');
  ctx.db.exec('INSERT INTO relatorios VALUES (?,?,?,?,?)', rel, id, agora, usuario, verificacao);
  return rel;
}

export const listarRelatorios = (ctx, id) =>
  ctx.db.todos('SELECT * FROM relatorios WHERE votacao_id=? ORDER BY emitido_em DESC', id);

export function relatorio(ctx, id) {
  const r = ctx.db.um('SELECT * FROM relatorios WHERE id=?', id);
  exigir(r, 'Relatório não encontrado.', 404);
  return r;
}

export function validarRelatorio(ctx, codigo) {
  const r = ctx.db.um('SELECT * FROM relatorios WHERE verificacao=?', String(codigo ?? '').trim().toUpperCase());
  exigir(r, 'Nenhum relatório encontrado com este código.', 404);
  const x = resultado(ctx, r.votacao_id);
  return {
    relatorio: r.id, emitido_em: r.emitido_em, integro: x.integro, hash: x.hash,
    votacao: x.dados.votacao.nome, igreja: x.dados.votacao.igreja, data: x.dados.votacao.data,
    encerrada_em: x.dados.votacao.encerrada_em, participantes: x.dados.estatisticas.participantes, votos: x.dados.estatisticas.votos
  };
}
