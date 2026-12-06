import { Router } from 'express';
import { createReadStream, unlinkSync } from 'node:fs';
import QRCode from 'qrcode';
import {
  Erro, auditar, auditoriaIntegra, conferirSenha, exigir, hashSenha, inteiro, lerCookie, novoToken, sha256, texto, validarSenha
} from './seguranca.js';
import * as cad from './dominio/cadastro.js';
import * as ses from './dominio/sessoes.js';
import * as apu from './dominio/apuracao.js';
import { gerarPdf } from './relatorio-pdf.js';

const DOZE_HORAS = 12 * 3600e3;
const PAPEIS = ['admin', 'mesario', 'apresentacao'];

export function criarRotas(ctx) {
  const { db, config } = ctx;
  const r = Router();
  const num = (v) => inteiro(v, 'identificador', { min: 1 });
  const biscoito = (idade) => ({ httpOnly: true, sameSite: 'strict', secure: config.cookieSeguro, path: '/', maxAge: idade });
  const baseUrl = (req) => config.urlPublica || `${req.protocol}://${req.get('host')}`;
  const registrar = (req, acao, detalhes = {}) =>
    auditar(db, { usuario: req.usuario?.login ?? 'sistema', acao, detalhes, ip: req.ip });
  const mudou = () => ctx.canal.emitir('votacao');

  r.use((req, res, next) => {
    ctx.limitar(`geral|${req.ip}`, config.limiteGeral);
    const token = lerCookie(req, 'iml_sid');
    if (token) {
      const l = db.um(`SELECT u.*, l.csrf, l.token_hash FROM logins l JOIN usuarios u ON u.id=l.usuario_id
        WHERE l.token_hash=? AND l.expira_em>? AND u.ativo=1`, sha256(token), Date.now());
      if (l) req.usuario = l;
    }
    next();
  });

  const logado = (req, res, next) => {
    exigir(req.usuario, 'Faça login para continuar.', 401);
    if (req.method !== 'GET') exigir(req.get('x-csrf-token') === req.usuario.csrf, 'Sessão inválida. Recarregue a página.', 403);
    next();
  };
  const pode = (permissao) => [logado, (req, res, next) => {
    exigir(db.um('SELECT 1 FROM permissoes WHERE papel=? AND permissao=?', req.usuario.papel, permissao),
      'Você não tem permissão para esta ação.', 403);
    next();
  }];
  const perfil = (u) => ({
    usuario: { id: u.id, nome: u.nome, login: u.login, papel: u.papel },
    permissoes: db.todos('SELECT permissao FROM permissoes WHERE papel=?', u.papel).map((p) => p.permissao),
    csrf: u.csrf,
    demo: config.demo
  });

  /* Autenticação */
  r.post('/auth/entrar', (req, res) => {
    const login = String(req.body?.login ?? '').trim();
    ctx.limitar(`login|${req.ip}|${login.toLowerCase()}`, 8);
    const u = db.um('SELECT * FROM usuarios WHERE login=? AND ativo=1', login);
    const ok = u && conferirSenha(req.body?.senha, u.senha_hash);
    if (!ok) auditar(db, { usuario: login.slice(0, 40) || '-', acao: 'login.falhou', ip: req.ip });
    exigir(ok, 'Usuário ou senha incorretos.', 401);
    const token = novoToken();
    const csrf = novoToken();
    db.exec('DELETE FROM logins WHERE expira_em<?', Date.now());
    db.exec('INSERT INTO logins VALUES (?,?,?,?)', sha256(token), u.id, csrf, Date.now() + DOZE_HORAS);
    auditar(db, { usuario: u.login, acao: 'login', ip: req.ip });
    res.cookie('iml_sid', token, biscoito(DOZE_HORAS)).json(perfil({ ...u, csrf }));
  });
  r.get('/auth/eu', logado, (req, res) => res.json(perfil(req.usuario)));
  r.post('/auth/sair', logado, (req, res) => {
    db.exec('DELETE FROM logins WHERE token_hash=?', req.usuario.token_hash);
    res.clearCookie('iml_sid', { path: '/' }).json({ ok: true });
  });
  r.post('/auth/senha', logado, (req, res) => {
    exigir(conferirSenha(req.body.atual, req.usuario.senha_hash), 'Senha atual incorreta.');
    db.exec('UPDATE usuarios SET senha_hash=? WHERE id=?', hashSenha(validarSenha(req.body.nova)), req.usuario.id);
    db.exec('DELETE FROM logins WHERE usuario_id=? AND token_hash<>?', req.usuario.id, req.usuario.token_hash);
    registrar(req, 'usuario.senha');
    res.json({ ok: true });
  });

  /* Público */
  r.get('/publico/info', (req, res) => res.json({
    demo: config.demo,
    logo_id: db.um("SELECT valor FROM configuracoes WHERE chave='logo_id'")?.valor ?? null
  }));
  r.get('/publico/validar/:codigo', (req, res) => {
    ctx.limitar(`validar|${req.ip}`, 30);
    res.json(apu.validarRelatorio(ctx, req.params.codigo));
  });

  /* Painel e votações */
  r.get('/admin/eventos', pode('painel.ver'), (req, res) => ctx.canal.conectar(req, res, 'admin'));
  r.get('/admin/votacoes', pode('painel.ver'), (req, res) => res.json(cad.listarVotacoes(db)));
  r.get('/admin/votacoes/:id', pode('painel.ver'), (req, res) =>
    res.json({ ...cad.detalhar(db, req.params.id), pendencias: cad.pendencias(db, req.params.id), criterios: cad.CRITERIOS }));
  r.get('/admin/votacoes/:id/painel', pode('painel.ver'), (req, res) =>
    res.json({ ...apu.painel(ctx, req.params.id), urnas: ses.listarUrnas(ctx) }));
  r.post('/admin/votacoes', pode('votacoes.gerir'), (req, res) => {
    const id = cad.criarVotacao(db, req.body);
    registrar(req, 'votacao.criada', { votacao: id, nome: req.body.nome });
    mudou();
    res.status(201).json({ id });
  });
  r.put('/admin/votacoes/:id', pode('votacoes.gerir'), (req, res) => {
    cad.editarVotacao(db, req.params.id, req.body);
    registrar(req, 'votacao.editada', { votacao: req.params.id });
    mudou();
    res.json({ ok: true });
  });
  r.delete('/admin/votacoes/:id', pode('votacoes.gerir'), (req, res) => {
    cad.excluirVotacao(db, req.params.id);
    registrar(req, 'votacao.excluida', { votacao: req.params.id });
    mudou();
    res.json({ ok: true });
  });
  r.post('/admin/votacoes/:id/duplicar', pode('votacoes.gerir'), (req, res) => {
    const id = cad.duplicarVotacao(db, req.params.id);
    registrar(req, 'votacao.duplicada', { origem: req.params.id, votacao: id });
    mudou();
    res.status(201).json({ id });
  });
  r.post('/admin/votacoes/:id/acao', pode('votacoes.gerir'), (req, res) => {
    const { acao } = req.body;
    cad.mudarStatus(db, req.params.id, acao);
    if (acao === 'iniciar') {
      ctx.apresentacao.comando('espera');
      apu.fazerBackup(ctx, 'inicio');
    }
    registrar(req, `votacao.${acao}`, { votacao: req.params.id });
    mudou();
    res.json({ ok: true });
  });
  r.post('/admin/votacoes/:id/encerrar', pode('votacoes.gerir'), (req, res) => {
    ctx.limitar(`encerrar|${req.usuario.id}`, 8);
    apu.encerrar(ctx, req.params.id, req.body, req.usuario);
    registrar(req, 'votacao.encerrada', { votacao: req.params.id });
    res.json({ ok: true });
  });

  /* Categorias, candidatos e imagens */
  const cadastro = (metodo, caminho, acao, executar) => r[metodo](caminho, pode('votacoes.gerir'), (req, res) => {
    const saida = executar(req);
    registrar(req, acao, { alvo: req.params.id });
    mudou();
    res.json(saida === undefined ? { ok: true } : { id: saida });
  });
  cadastro('post', '/admin/votacoes/:id/categorias', 'categoria.criada', (q) => cad.criarCategoria(db, q.params.id, q.body));
  cadastro('put', '/admin/votacoes/:id/ordem-categorias', 'categoria.reordenada', (q) => cad.ordenarCategorias(db, q.params.id, q.body.ids));
  cadastro('put', '/admin/categorias/:id', 'categoria.editada', (q) => cad.editarCategoria(db, num(q.params.id), q.body));
  cadastro('delete', '/admin/categorias/:id', 'categoria.excluida', (q) => cad.excluirCategoria(db, num(q.params.id)));
  cadastro('post', '/admin/categorias/:id/candidatos', 'candidato.criado', (q) => cad.criarCandidato(db, num(q.params.id), q.body));
  cadastro('put', '/admin/categorias/:id/ordem-candidatos', 'candidato.reordenado', (q) => cad.ordenarCandidatos(db, num(q.params.id), q.body.ids));
  cadastro('put', '/admin/candidatos/:id', 'candidato.editado', (q) => cad.editarCandidato(db, num(q.params.id), q.body));
  cadastro('delete', '/admin/candidatos/:id', 'candidato.excluido', (q) => cad.excluirCandidato(db, num(q.params.id)));
  cadastro('post', '/admin/votacoes/:id/pessoas', 'pessoa.criada', (q) => cad.criarPessoa(db, q.params.id, q.body));
  r.post('/admin/votacoes/:id/pessoas/lote', pode('votacoes.gerir'), (req, res) => {
    const saida = cad.criarPessoas(db, req.params.id, req.body.lista);
    registrar(req, 'pessoa.lote', { votacao: req.params.id, novos: saida.novos });
    mudou();
    res.status(201).json(saida);
  });
  cadastro('put', '/admin/pessoas/:id', 'pessoa.editada', (q) => cad.editarPessoa(db, num(q.params.id), q.body));
  cadastro('delete', '/admin/pessoas/:id', 'pessoa.excluida', (q) => cad.excluirPessoa(db, num(q.params.id)));
  cadastro('post', '/admin/pessoas/:id/cargo', 'pessoa.atribuida', (q) => cad.atribuirPessoa(db, num(q.params.id), num(q.body.categoria_id)));
  cadastro('put', '/admin/candidatos/:id/cargo', 'candidato.movido', (q) => cad.moverCandidato(db, num(q.params.id), num(q.body.categoria_id)));
  r.post('/admin/imagens', pode('votacoes.gerir'), (req, res) => res.status(201).json({ id: cad.salvarImagem(db, req.body.dataUrl) }));

  /* Participantes e autorizações */
  r.get('/admin/votacoes/:id/participantes', pode('participantes.gerir'), (req, res) => res.json(cad.listarParticipantes(db, req.params.id)));
  r.post('/admin/votacoes/:id/participantes', pode('participantes.gerir'), (req, res) => {
    const saida = cad.adicionarParticipantes(db, req.params.id, req.body.lista);
    registrar(req, 'participantes.cadastrados', { votacao: req.params.id, ...saida });
    mudou();
    res.json(saida);
  });
  r.put('/admin/participantes/:id/presenca', pode('participantes.gerir'), (req, res) => {
    cad.marcarPresenca(db, num(req.params.id), req.body.presente);
    registrar(req, 'participante.presenca', { participante: num(req.params.id), presente: Boolean(req.body.presente) });
    mudou();
    res.json({ ok: true });
  });
  r.delete('/admin/participantes/:id', pode('participantes.gerir'), (req, res) => {
    cad.excluirParticipante(db, num(req.params.id));
    registrar(req, 'participante.excluido', { participante: num(req.params.id) });
    mudou();
    res.json({ ok: true });
  });
  r.post('/admin/votacoes/:id/anonimizar', pode('usuarios.gerir'), (req, res) => {
    const n = cad.anonimizarParticipantes(db, req.params.id);
    registrar(req, 'participantes.anonimizados', { votacao: req.params.id, n });
    mudou();
    res.json({ n });
  });
  r.post('/admin/votacoes/:id/codigos', pode('sessoes.gerir'), async (req, res) => {
    const codigos = ses.emitirCodigos(ctx, req.params.id, req.body);
    registrar(req, 'autorizacao.codigos', { votacao: req.params.id, quantidade: codigos.length, participante: req.body.participante_id ?? null });
    const base = baseUrl(req);
    res.json(await Promise.all(codigos.map(async (c) => ({ ...c, qr: await QRCode.toDataURL(`${base}/urna#codigo=${c.codigo}`, { margin: 1, width: 220 }) }))));
  });

  /* Sessões e urnas */
  r.get('/admin/votacoes/:id/sessoes', pode('sessoes.gerir'), (req, res) => res.json(ses.listarSessoes(ctx, req.params.id)));
  r.post('/admin/sessoes', pode('sessoes.gerir'), (req, res) => {
    const s = ses.autorizarNaUrna(ctx, req.body);
    registrar(req, 'sessao.autorizada', { sessao: s.codigo, urna: req.body.urna_id });
    res.status(201).json({ codigo: s.codigo });
  });
  r.post('/admin/sessoes/:id/cancelar', pode('sessoes.gerir'), (req, res) => {
    const s = ses.cancelarSessao(ctx, req.params.id);
    registrar(req, 'sessao.cancelada', { sessao: s.codigo });
    res.json({ ok: true });
  });
  r.post('/admin/sessoes/:id/transferir', pode('sessoes.gerir'), (req, res) => {
    const s = ses.transferirSessao(ctx, req.params.id, num(req.body.urna_id));
    registrar(req, 'sessao.transferida', { sessao: s.codigo, urna: s.urna });
    res.json({ ok: true });
  });
  r.get('/admin/urnas', pode('sessoes.gerir'), (req, res) => res.json(ses.listarUrnas(ctx)));
  r.post('/admin/urnas', pode('urnas.gerir'), (req, res) => {
    const u = ses.criarUrna(ctx, req.body.nome);
    registrar(req, 'urna.criada', { urna: u.id });
    res.status(201).json(u);
  });
  r.post('/admin/urnas/:id/parear', pode('urnas.gerir'), (req, res) => {
    const u = ses.gerarPareamento(ctx, num(req.params.id));
    registrar(req, 'urna.novo_pareamento', { urna: num(req.params.id) });
    res.json(u);
  });
  r.delete('/admin/urnas/:id', pode('urnas.gerir'), (req, res) => {
    ses.desativarUrna(ctx, num(req.params.id));
    registrar(req, 'urna.desativada', { urna: num(req.params.id) });
    res.json({ ok: true });
  });

  /* Resultados e relatórios */
  r.get('/admin/votacoes/:id/resultado', pode('resultados.ver'), (req, res) =>
    res.json({ ...apu.resultado(ctx, req.params.id), apresentacao: ctx.apresentacao.estado().estado }));
  r.post('/admin/votacoes/:id/desempate', pode('votacoes.gerir'), (req, res) => {
    const id = apu.criarDesempate(ctx, req.params.id);
    registrar(req, 'votacao.desempate', { origem: req.params.id, votacao: id });
    mudou();
    res.status(201).json({ id });
  });
  r.get('/admin/votacoes/:id/csv', pode('relatorios.emitir'), (req, res) => {
    const conteudo = apu.csv(ctx, req.params.id);
    registrar(req, 'relatorio.csv', { votacao: req.params.id });
    res.type('text/csv; charset=utf-8').attachment('resultados.csv').send(conteudo);
  });
  r.get('/admin/votacoes/:id/relatorios', pode('relatorios.emitir'), (req, res) => res.json(apu.listarRelatorios(ctx, req.params.id)));
  r.post('/admin/votacoes/:id/relatorios', pode('relatorios.emitir'), (req, res) => {
    const id = apu.emitirRelatorio(ctx, req.params.id, req.usuario.nome);
    registrar(req, 'relatorio.emitido', { votacao: req.params.id, relatorio: id });
    res.status(201).json({ id });
  });
  r.get('/admin/relatorios/:id/pdf', pode('relatorios.emitir'), async (req, res) => {
    const rel = apu.relatorio(ctx, req.params.id);
    const { dados, hash, integro } = apu.resultado(ctx, rel.votacao_id);
    exigir(integro, 'Falha na verificação de integridade da apuração. O relatório não foi gerado.', 409);
    const pdf = await gerarPdf({
      dados, hash, relatorio: rel, fuso: config.fuso,
      urlValidacao: `${baseUrl(req)}/validar?codigo=${rel.verificacao}`,
      imagem: (id) => {
        const i = db.um('SELECT dados FROM imagens WHERE id=?', id);
        return i ? Buffer.from(i.dados) : null;
      }
    });
    // O visualizador de PDF do navegador é bloqueado por "object-src 'none'".
    res.removeHeader('Content-Security-Policy');
    res.type('application/pdf')
      .set('Content-Disposition', `${req.query.baixar ? 'attachment' : 'inline'}; filename="${rel.id}.pdf"`)
      .send(pdf);
  });

  /* Usuários, configurações, backup e auditoria */
  r.get('/admin/usuarios', pode('usuarios.gerir'), (req, res) =>
    res.json(db.todos('SELECT id,nome,login,papel,ativo FROM usuarios ORDER BY nome')));
  r.post('/admin/usuarios', pode('usuarios.gerir'), (req, res) => {
    const b = req.body;
    exigir(PAPEIS.includes(b.papel), 'Perfil inválido.');
    const login = texto(b.login, 'Usuário', { max: 40 });
    exigir(!db.um('SELECT 1 FROM usuarios WHERE login=?', login), 'Este usuário já existe.', 409);
    db.exec('INSERT INTO usuarios (nome,login,senha_hash,papel,criado_em) VALUES (?,?,?,?,?)',
      texto(b.nome, 'Nome'), login, hashSenha(validarSenha(b.senha)), b.papel, Date.now());
    registrar(req, 'usuario.criado', { login, papel: b.papel });
    res.status(201).json({ ok: true });
  });
  r.put('/admin/usuarios/:id', pode('usuarios.gerir'), (req, res) => {
    const u = db.um('SELECT * FROM usuarios WHERE id=?', num(req.params.id));
    exigir(u, 'Usuário não encontrado.', 404);
    const b = req.body;
    const papel = b.papel ?? u.papel;
    const ativo = b.ativo === undefined ? u.ativo : Number(Boolean(b.ativo));
    exigir(PAPEIS.includes(papel), 'Perfil inválido.');
    exigir(u.id !== req.usuario.id || (papel === 'admin' && ativo), 'Você não pode remover seu próprio acesso de administrador.');
    const senha = b.senha ? hashSenha(validarSenha(b.senha)) : u.senha_hash;
    db.exec('UPDATE usuarios SET nome=?, papel=?, ativo=?, senha_hash=? WHERE id=?', texto(b.nome ?? u.nome, 'Nome'), papel, ativo, senha, u.id);
    if (u.id !== req.usuario.id) db.exec('DELETE FROM logins WHERE usuario_id=?', u.id);
    registrar(req, 'usuario.editado', { login: u.login, papel, ativo });
    res.json({ ok: true });
  });
  r.get('/admin/configuracoes', pode('painel.ver'), (req, res) => res.json(
    Object.fromEntries(db.todos("SELECT chave, valor FROM configuracoes WHERE chave IN ('logo_id','igreja')").map((c) => [c.chave, c.valor]))));
  r.put('/admin/configuracoes', pode('config.gerir'), (req, res) => {
    const salvar = (chave, valor) => (valor
      ? db.exec('INSERT INTO configuracoes VALUES (?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', chave, valor)
      : db.exec('DELETE FROM configuracoes WHERE chave=?', chave));
    if (req.body.logo_id !== undefined) {
      exigir(!req.body.logo_id || db.um('SELECT 1 FROM imagens WHERE id=?', req.body.logo_id), 'Imagem não encontrada.');
      salvar('logo_id', req.body.logo_id);
    }
    if (req.body.igreja !== undefined) salvar('igreja', texto(req.body.igreja, 'Igreja', { opcional: true }));
    registrar(req, 'configuracoes.alteradas');
    mudou();
    res.json({ ok: true });
  });
  r.get('/admin/backup', pode('config.gerir'), (req, res) => {
    exigir(!cad.votacaoAtiva(db), 'O download de backup fica bloqueado durante uma votação, para preservar o sigilo dos resultados parciais.', 409);
    const arquivo = apu.fazerBackup(ctx, 'download');
    registrar(req, 'backup.baixado');
    res.attachment('backup-urna.db');
    createReadStream(arquivo).on('close', () => { try { unlinkSync(arquivo); } catch { /* já removido */ } }).pipe(res);
  });
  r.get('/admin/auditoria', pode('auditoria.ver'), (req, res) => res.json({
    integra: auditoriaIntegra(db),
    registros: db.todos('SELECT id, em, usuario, acao, detalhes, ip FROM auditoria ORDER BY id DESC LIMIT 500')
  }));

  /* Apresentação */
  r.get('/telao/eventos', pode('apresentacao.ver'), (req, res) => ctx.canal.conectar(req, res, 'telao'));
  r.get('/telao/estado', pode('apresentacao.ver'), (req, res) => res.json(ctx.apresentacao.estado()));
  r.post('/telao/comando', pode('apresentacao.controlar'), (req, res) => {
    const { comando, votacao } = req.body;
    ctx.apresentacao.comando(comando, votacao);
    if (comando === 'apresentar') registrar(req, 'apresentacao.iniciada', { votacao });
    res.json({ ok: true });
  });

  /* Urna */
  const aparelho = (req, res, next) => {
    req.urna = ses.urnaPorToken(ctx, lerCookie(req, 'iml_urna'));
    exigir(req.urna, 'Este aparelho não está pareado como urna.', 401);
    if (req.method !== 'GET') exigir(req.get('x-urna') === '1', 'Requisição inválida.', 403);
    next();
  };
  r.post('/urna/parear', (req, res) => {
    ctx.limitar(`parear|${req.ip}`, 10);
    exigir(req.get('x-urna') === '1', 'Requisição inválida.', 403);
    const { token, urna } = ses.parear(ctx, req.body.codigo);
    auditar(db, { usuario: urna.nome, acao: 'urna.pareada', ip: req.ip });
    res.cookie('iml_urna', token, biscoito(365 * 86400e3)).json({ ok: true });
  });
  r.get('/urna/eventos', aparelho, (req, res) => ctx.canal.conectar(req, res, 'urna'));
  r.get('/urna/estado', aparelho, (req, res) => res.json(ses.estadoUrna(ctx, req.urna)));
  r.post('/urna/entrar', aparelho, (req, res) => {
    ctx.limitar(`codigo|${req.urna.id}`, 12);
    ses.entrarComCodigo(ctx, req.urna, req.body.codigo);
    res.json(ses.estadoUrna(ctx, req.urna));
  });
  r.post('/urna/iniciar', aparelho, (req, res) => {
    const criada = ses.iniciarSessao(ctx, req.urna);
    if (criada) auditar(db, { usuario: req.urna.nome, acao: 'sessao.iniciada', detalhes: { sessao: criada }, ip: req.ip });
    res.json(ses.estadoUrna(ctx, req.urna));
  });
  r.post('/urna/voto', aparelho, (req, res) => res.json(ses.votar(ctx, req.urna, req.body)));
  r.post('/urna/ping', aparelho, (req, res) => {
    ses.pulsar(ctx, req.urna);
    res.json({ ok: true });
  });

  r.use(() => { throw new Erro(404, 'Recurso não encontrado.'); });
  return r;
}
