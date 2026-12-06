import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { criarApp } from '../server/app.js';
import { RAIZ } from '../server/config.js';
import { classificar } from '../server/dominio/apuracao.js';
import { varrerInterrompidas } from '../server/dominio/sessoes.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const dir = path.join(RAIZ, 'dados-teste', `api-${process.pid}`);
let ctx; let fechar; let servidor; let base;
let admin; let mesario; let telao; let urnaA; let urnaB; let urnaAId; let urnaBId;
let vid; let eleicao; let participantes;

function cliente() {
  const jar = {};
  let csrf = '';
  async function chamar(metodo, url, corpo, extras = {}) {
    const res = await fetch(base + url, {
      method: metodo,
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'x-urna': '1', cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...extras },
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0].split('=');
      jar[k] = v;
    }
    const json = res.headers.get('content-type')?.includes('json');
    return { status: res.status, dados: json ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  }
  return {
    get: (u) => chamar('GET', u),
    post: (u, c = {}, h) => chamar('POST', u, c, h),
    put: (u, c = {}) => chamar('PUT', u, c),
    del: (u) => chamar('DELETE', u),
    async entrar(login, senha) {
      const r = await chamar('POST', '/api/auth/entrar', { login, senha });
      csrf = r.dados.csrf ?? '';
      return r;
    }
  };
}

const ok = (r, status = 200) => {
  assert.equal(r.status, status, JSON.stringify(r.dados));
  return r.dados;
};
const estado = async (u) => ok(await u.get('/api/urna/estado'));
const votar = (u, s, escolha) => u.post('/api/urna/voto', { sessao: s.id, categoria: s.categoria.id, candidato: escolha });

async function codigoPara(indice) {
  return ok(await admin.post(`/api/admin/votacoes/${vid}/codigos`, { participante_id: participantes[indice].id }))[0].codigo;
}

async function sessaoCompleta(u, codigo, escolher) {
  ok(await u.post('/api/urna/entrar', { codigo }));
  return votarTudo(u, escolher);
}

async function votarTudo(u, escolher) {
  for (;;) {
    const { sessao } = await estado(u);
    const r = ok(await votar(u, sessao, escolher(sessao.categoria)));
    if (r.concluida) return sessao.id;
  }
}
const primeiro = (c) => c.candidatos[0].id;

before(async () => {
  const app = criarApp({ dirDados: dir, adminUsuario: 'admin', adminSenha: 'senha-forte-1', intervaloMinimoMs: 0, limiteGeral: 1e6 });
  ({ ctx, fechar } = app);
  await new Promise((r) => (servidor = app.app.listen(0, r)));
  base = `http://127.0.0.1:${servidor.address().port}`;
  [admin, mesario, telao, urnaA, urnaB] = [cliente(), cliente(), cliente(), cliente(), cliente()];
});

after(() => {
  fechar();
  servidor.closeAllConnections();
  servidor.close();
  rmSync(dir, { recursive: true, force: true });
});

test('autenticação, CSRF e origem', async () => {
  ok(await admin.get('/api/admin/votacoes'), 401);
  ok(await admin.entrar('admin', 'errada'), 401);
  ok(await admin.entrar('admin', 'senha-forte-1'));
  ok(await admin.post('/api/admin/votacoes', {}, { 'x-csrf-token': 'x' }), 403);
  ok(await admin.post('/api/admin/votacoes', {}, { origin: 'http://malicioso.example' }), 403);
});

test('perfis e permissões', async () => {
  ok(await admin.post('/api/admin/usuarios', { nome: 'M', login: 'mesa', papel: 'mesario', senha: 'senha-forte-2' }), 201);
  ok(await admin.post('/api/admin/usuarios', { nome: 'T', login: 'tela', papel: 'apresentacao', senha: 'senha-forte-3' }), 201);
  ok(await mesario.entrar('mesa', 'senha-forte-2'));
  ok(await telao.entrar('tela', 'senha-forte-3'));
  ok(await mesario.post('/api/admin/votacoes', { nome: 'X' }), 403);
  ok(await mesario.get('/api/admin/auditoria'), 403);
  ok(await telao.get('/api/admin/votacoes'), 403);
  assert.ok(!JSON.stringify(ok(await admin.get('/api/admin/usuarios'))).includes('scrypt'));
});

test('criação de votação, categorias, candidatos e fotos', async () => {
  vid = ok(await admin.post('/api/admin/votacoes', { nome: 'Eleição Teste', igreja: 'IML Teste', data: '2027-01-10' }), 201).id;
  eleicao = ok(await admin.get(`/api/admin/votacoes/${vid}`));
  assert.deepEqual(eleicao.categorias.map((c) => c.nome).slice(0, 3), ['Secretário', 'Tesoureiro', 'Diretor de Patrimônio']);
  assert.equal(eleicao.categorias.length, 8);
  ok(await admin.post(`/api/admin/votacoes/${vid}/acao`, { acao: 'iniciar' }), 409);

  ok(await admin.post('/api/admin/imagens', { dataUrl: 'data:image/gif;base64,R0lGODlh' }), 400);
  ok(await admin.post('/api/admin/imagens', { dataUrl: `data:image/jpeg;base64,${'A'.repeat(200)}` }), 400);
  const foto = ok(await admin.post('/api/admin/imagens', { dataUrl: PNG }), 201).id;
  assert.equal((await admin.get(`/img/${foto}`)).status, 200);

  for (const [i, c] of eleicao.categorias.entries()) {
    for (let n = 1; n <= (i === 0 ? 6 : 2); n++) {
      ok(await admin.post(`/api/admin/categorias/${c.id}/candidatos`, { nome: `Pessoa ${n}`, foto_id: foto }));
    }
  }
  eleicao = ok(await admin.get(`/api/admin/votacoes/${vid}`));
  assert.equal(eleicao.categorias[0].candidatos.filter((c) => c.principal).length, 4);
  ok(await admin.put(`/api/admin/candidatos/${eleicao.categorias[0].candidatos[5].id}`, { principal: true }), 400);
  assert.deepEqual(eleicao.categorias.map((c) => c.max_escolhas), [1, 1, 1, 1, 1, 3, 1, 1]);
  ok(await admin.put(`/api/admin/categorias/${eleicao.categorias[0].id}`, { max_escolhas: 0 }), 400);
  ok(await admin.put(`/api/admin/categorias/${eleicao.categorias[0].id}`, { max_escolhas: 3 }));
  const extra = ok(await admin.post(`/api/admin/votacoes/${vid}/categorias`, { nome: 'Temporária' })).id;
  ok(await admin.del(`/api/admin/categorias/${extra}`));

  ok(await admin.post(`/api/admin/votacoes/${vid}/participantes`, { lista: Array.from({ length: 12 }, (_, i) => `Pessoa ${i};${i}`).join('\n') }));
  participantes = ok(await admin.get(`/api/admin/votacoes/${vid}/participantes`));
});

test('urnas, início oficial e bloqueio das configurações', async () => {
  // Sem pareamento: abrir a urna já registra o aparelho (cookie + IP).
  for (const cli of [urnaA, urnaB]) ok(await cli.get('/api/urna/estado'));
  const aparelhos = ok(await admin.get('/api/admin/urnas'));
  assert.equal(aparelhos.length, 2);
  [urnaAId, urnaBId] = aparelhos.map((u) => u.id);
  assert.equal((await estado(urnaA)).urna.id, urnaAId);
  assert.equal((await estado(urnaB)).urna.id, urnaBId);
  ok(await urnaA.post('/api/urna/entrar', { codigo: '000000' }), 409);
  ok(await urnaA.post('/api/urna/iniciar'), 409);
  ok(await admin.post(`/api/admin/votacoes/${vid}/acao`, { acao: 'iniciar' }));
  ok(await admin.put(`/api/admin/candidatos/${eleicao.categorias[0].candidatos[0].id}`, { nome: 'Outro' }), 409);
  ok(await admin.del(`/api/admin/categorias/${eleicao.categorias[0].id}`), 409);
  ok(await admin.put(`/api/admin/votacoes/${vid}`, { nome: 'Alterado' }), 409);
  const outra = ok(await admin.post(`/api/admin/votacoes/${vid}/duplicar`), 201).id;
  ok(await admin.post(`/api/admin/votacoes/${outra}/acao`, { acao: 'iniciar' }), 409);
  ok(await admin.get('/api/admin/backup'), 409);
});

test('resultados parciais inacessíveis', async () => {
  for (const url of ['resultado', 'csv']) ok(await admin.get(`/api/admin/votacoes/${vid}/${url}`), 403);
  ok(await admin.post(`/api/admin/votacoes/${vid}/relatorios`), 403);
  ok(await admin.post('/api/telao/comando', { comando: 'apresentar', votacao: vid }), 403);
  assert.equal(ok(await telao.get('/api/telao/estado')).resultado, null);
});

test('sessão por código: regras de voto, idempotência e sigilo', async () => {
  const codigo = await codigoPara(0);
  ok(await urnaA.post('/api/urna/entrar', { codigo: 'abc' }), 400);
  ok(await urnaA.post('/api/urna/entrar', { codigo }));
  ok(await urnaB.post('/api/urna/entrar', { codigo }), 409);
  const { sessao } = await estado(urnaA);
  const [c1, c2] = eleicao.categorias;
  ok(await urnaA.post('/api/urna/voto', { sessao: sessao.id, categoria: c2.id, candidato: c2.candidatos[0].id }), 409);
  ok(await urnaA.post('/api/urna/voto', { sessao: sessao.id, categoria: c1.id, candidato: c2.candidatos[0].id }), 400);
  ok(await urnaB.post('/api/urna/voto', { sessao: sessao.id, categoria: c1.id, candidato: c1.candidatos[0].id }), 404);

  ctx.config.intervaloMinimoMs = 5000;
  ok(await votar(urnaA, sessao, c1.candidatos[0].id), 429);
  ctx.config.intervaloMinimoMs = 0;

  ok(await votar(urnaA, sessao, c1.candidatos[0].id));
  assert.equal(ok(await votar(urnaA, sessao, c1.candidatos[0].id)).repetido, true);
  ok(await votar(urnaA, sessao, c1.candidatos[1].id), 409);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 0);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM escolhas_temporarias').n, 1);

  for (;;) {
    const s = (await estado(urnaA)).sessao;
    if (ok(await votar(urnaA, s, primeiro(s.categoria))).concluida) break;
  }
  assert.equal((await estado(urnaA)).sessao, null);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 8);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM escolhas_temporarias').n, 0);
  assert.equal(ctx.db.um("SELECT COUNT(*) n FROM autorizacoes WHERE status='utilizada' AND sessao_id IS NULL").n, 1);
  assert.deepEqual(ctx.db.todos('PRAGMA table_info(votos)').map((c) => c.name), ['id', 'votacao_id', 'categoria_id', 'candidato_id']);
  ok(await urnaA.post('/api/urna/entrar', { codigo }), 409);
  ok(await admin.post(`/api/admin/votacoes/${vid}/codigos`, { participante_id: participantes[0].id }), 409);
  const painel = ok(await admin.get(`/api/admin/votacoes/${vid}/painel`));
  assert.equal(painel.estatisticas.votos, 8);
  assert.ok(!JSON.stringify(painel).includes('candidato_id'));
  assert.ok(!JSON.stringify(ok(await admin.get(`/api/admin/votacoes/${vid}/sessoes`))).includes('Pessoa 0'));
});

test('autorização pelo mesário, cancelamento sem votos parciais e nova autorização', async () => {
  const corpo = { urna_id: urnaAId, participante_id: participantes[1].id };
  ok(await mesario.post('/api/admin/sessoes', corpo), 201);
  ok(await mesario.post('/api/admin/sessoes', { urna_id: urnaBId, participante_id: participantes[1].id }), 409);
  assert.equal((await estado(urnaA)).sessao.categoria, null);
  ok(await urnaA.post('/api/urna/iniciar'));
  const { sessao } = await estado(urnaA);
  ok(await votar(urnaA, sessao, primeiro(sessao.categoria)));
  ok(await mesario.post(`/api/admin/sessoes/${sessao.id}/cancelar`));
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 8);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM escolhas_temporarias').n, 0);
  ok(await votar(urnaA, sessao, primeiro(sessao.categoria)), 409);
  ok(await mesario.post('/api/admin/sessoes', corpo), 201);
  const nova = (await estado(urnaA)).sessao;
  ok(await mesario.post(`/api/admin/sessoes/${nova.id}/cancelar`));
});

test('duas urnas simultâneas', async () => {
  const codigos = [await codigoPara(2), await codigoPara(3)];
  const ids = await Promise.all([sessaoCompleta(urnaA, codigos[0], primeiro), sessaoCompleta(urnaB, codigos[1], (c) => c.candidatos[1].id)]);
  assert.equal(new Set(ids).size, 2);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 24);
  ok(await mesario.post(`/api/admin/sessoes/${ids[0]}/cancelar`), 409);
});

test('aparelho livre: voto múltiplo, retomada por IP e reinício da sessão', async () => {
  ok(await urnaA.post('/api/urna/iniciar'));
  const { sessao } = await estado(urnaA);
  const c = sessao.categoria;
  assert.equal(c.max, 3);
  const ids = c.candidatos.map((x) => x.id);
  const enviar = (u, candidatos) => u.post('/api/urna/voto', { sessao: sessao.id, categoria: c.id, candidatos });
  ok(await enviar(urnaA, []), 400);
  ok(await enviar(urnaA, ids.slice(0, 4)), 400);
  ok(await enviar(urnaA, [ids[0], 999999]), 400);
  ok(await enviar(urnaA, [ids[1], ids[0], ids[1]]));
  assert.equal(ok(await enviar(urnaA, [ids[0], ids[1]])).repetido, true);
  ok(await enviar(urnaA, [ids[0], ids[2]]), 409);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 24);

  // Aparelho novo no mesmo IP: com a urna ativa, vira outra urna; sem sinal, retoma a sessão.
  ok(await urnaA.post('/api/urna/ping'));
  assert.notEqual((await estado(cliente())).urna.id, urnaAId);
  ctx.db.exec('UPDATE urnas SET ultimo_contato=1 WHERE id=?', urnaAId);
  const outro = cliente();
  const retomada = await estado(outro);
  assert.equal(retomada.urna.id, urnaAId);
  assert.deepEqual([retomada.sessao.id, retomada.sessao.feitas], [sessao.id, 1]);

  ok(await outro.post('/api/urna/reiniciar'));
  assert.equal((await estado(outro)).sessao.feitas, 0);
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM escolhas_temporarias').n, 0);
  ok(await urnaB.post('/api/urna/reiniciar'), 409);

  for (;;) {
    const s = (await estado(outro)).sessao;
    const escolhas = s.categoria.id === c.id ? [s.categoria.candidatos[0].id, s.categoria.candidatos[1].id] : [primeiro(s.categoria)];
    if (ok(await outro.post('/api/urna/voto', { sessao: s.id, categoria: s.categoria.id, candidatos: escolhas })).concluida) break;
  }
  assert.equal(ctx.db.um('SELECT COUNT(*) n FROM votos').n, 33);
});

test('interrupção, recuperação, transferência e bloqueio do encerramento', async () => {
  ok(await urnaA.post('/api/urna/entrar', { codigo: await codigoPara(4) }));
  let { sessao } = await estado(urnaA);
  ok(await votar(urnaA, sessao, primeiro(sessao.categoria)));
  ctx.db.exec('UPDATE sessoes SET ultimo_contato=1 WHERE id=?', sessao.id);
  varrerInterrompidas(ctx);
  assert.equal((await estado(urnaA)).sessao.status, 'interrompida');
  ok(await urnaA.post('/api/urna/ping'));
  assert.equal((await estado(urnaA)).sessao.status, 'andamento');

  const encerrar = { senha: 'senha-forte-1', confirmacao: 'ENCERRAR' };
  ok(await admin.post(`/api/admin/votacoes/${vid}/encerrar`, encerrar), 409);
  ok(await mesario.post(`/api/admin/sessoes/${sessao.id}/transferir`, { urna_id: urnaBId }));
  assert.equal((await estado(urnaA)).sessao, null);
  sessao = (await estado(urnaB)).sessao;
  assert.equal(sessao.feitas, 1);
  for (;;) {
    sessao = (await estado(urnaB)).sessao;
    if (ok(await votar(urnaB, sessao, primeiro(sessao.categoria))).concluida) break;
  }
});

test('pausa bloqueia votos; encerramento e apuração', async () => {
  ok(await admin.post(`/api/admin/votacoes/${vid}/acao`, { acao: 'pausar' }));
  ok(await urnaA.post('/api/urna/entrar', { codigo: '123456' }), 409);
  ok(await admin.post(`/api/admin/votacoes/${vid}/acao`, { acao: 'retomar' }));
  const sobra = await codigoPara(5);
  ok(await admin.post(`/api/admin/votacoes/${vid}/encerrar`, { senha: 'errada', confirmacao: 'ENCERRAR' }), 400);
  ok(await admin.post(`/api/admin/votacoes/${vid}/encerrar`, { senha: 'senha-forte-1', confirmacao: 'ENCERRAR' }));
  ok(await urnaA.post('/api/urna/entrar', { codigo: sobra }), 409);
  ok(await admin.post(`/api/admin/votacoes/${vid}/codigos`, { quantidade: 1 }), 409);

  const r = ok(await admin.get(`/api/admin/votacoes/${vid}/resultado`));
  assert.equal(r.integro, true);
  assert.equal(r.dados.estatisticas.participantes, 5);
  assert.equal(r.dados.estatisticas.votos, 41);
  assert.equal(r.dados.estatisticas.canceladas, 2);
  const [sec] = r.dados.categorias;
  assert.deepEqual([sec.candidatos[0].votos, sec.candidatos[0].percentual, sec.candidatos[0].situacao], [4, 66.67, 'eleito']);
  assert.ok(r.dados.categorias.every((c) => c.total === (c.id === sec.id ? 6 : 5)));
});

test('imutabilidade no banco', () => {
  assert.throws(() => ctx.db.exec('UPDATE votos SET candidato_id=candidato_id'), /alterados/);
  assert.throws(() => ctx.db.exec('DELETE FROM votos'), /excluídos/);
  assert.throws(() => ctx.db.exec('DELETE FROM resultados'), /imutável/);
  assert.throws(() => ctx.db.exec("UPDATE votacoes SET status='andamento' WHERE id=?", vid), /não permitida/);
  assert.throws(() => ctx.db.exec("UPDATE sessoes SET status='cancelada' WHERE status='concluida'"), /não podem/);
});

test('PDF, CSV, validação e apresentação', async () => {
  const rel = ok(await admin.post(`/api/admin/votacoes/${vid}/relatorios`), 201).id;
  const pdf = ok(await admin.get(`/api/admin/relatorios/${rel}/pdf`));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(ok(await admin.get(`/api/admin/votacoes/${vid}/csv`)).toString(), /"Secretário";"1"/);
  const { verificacao } = ok(await admin.get(`/api/admin/votacoes/${vid}/relatorios`))[0];
  assert.equal(ok(await cliente().get(`/api/publico/validar/${verificacao}`)).integro, true);
  ok(await cliente().get('/api/publico/validar/0000'), 404);

  ok(await telao.post('/api/telao/comando', { comando: 'apresentar', votacao: vid }));
  assert.equal(ok(await telao.get('/api/telao/estado')).estado.fase, 'abertura');
  for (const comando of ['proxima', 'proxima', 'anterior', 'pausar', 'repetir', 'auto', 'audio', 'geral']) {
    ok(await telao.post('/api/telao/comando', { comando }));
  }
  assert.equal(ok(await telao.get('/api/telao/estado')).estado.fase, 'geral');
  ok(await telao.post('/api/telao/comando', { comando: 'constructor' }), 400);
  ok(await mesario.post('/api/telao/comando', { comando: 'proxima' }), 403);
  assert.equal(ok(await admin.get('/api/admin/auditoria')).integra, true);
});

test('empates e critérios de desempate', async () => {
  const lista = () => [
    { id: 1, votos: 5, ordem: 1, nascimento: '1980-01-01', membresia: '2000-01-01' },
    { id: 2, votos: 5, ordem: 2, nascimento: '1960-01-01', membresia: '2000-01-01' },
    { id: 3, votos: 1, ordem: 3 }
  ];
  const sem = classificar(lista(), 1);
  assert.equal(sem.empate, true);
  assert.equal(sem.lista.filter((c) => c.situacao === 'eleito').length, 0);
  assert.equal(classificar(lista(), 1, ['membresia']).empate, true);
  const com = classificar(lista(), 1, ['membresia', 'idade']);
  assert.equal(com.empate, false);
  assert.deepEqual([com.lista[0].id, com.lista[0].situacao, com.lista[1].posicao], [2, 'eleito', 2]);
  assert.equal(classificar(lista(), 2).empate, false);
  assert.equal(classificar([{ votos: 0, ordem: 1 }, { votos: 0, ordem: 2 }], 1).lista.some((c) => c.situacao === 'eleito'), false);
});

test('banco de pessoas: lote, cargos por arrastar, movimentação e bloqueio', async () => {
  const id = ok(await admin.post('/api/admin/votacoes', { nome: 'Pessoas', igreja: 'IML Teste', data: '2027-02-01' }), 201).id;
  const url = `/api/admin/votacoes/${id}`;
  const lote = ok(await admin.post(`${url}/pessoas/lote`, { lista: 'Ana Souza\nBruno Lima;Bruno\n  ana   souza \n\nCarla Dias' }), 201);
  assert.deepEqual([lote.novos, lote.ignorados], [3, 1]);
  ok(await admin.post(`${url}/pessoas/lote`, { lista: ' \n ' }), 400);
  ok(await mesario.post(`${url}/pessoas/lote`, { lista: 'Fulano' }), 403);
  let d = ok(await admin.get(url));
  assert.deepEqual(d.pessoas.map((p) => [p.nome, p.nome_exibicao]), [['Ana Souza', 'Ana Souza'], ['Bruno Lima', 'Bruno'], ['Carla Dias', 'Carla Dias']]);
  assert.ok(d.pessoas.every((p) => p.categorias.length === 0));
  const [ana, bruno] = d.pessoas;
  const [c1, c2, c3] = d.categorias;

  const candidato = ok(await admin.post(`/api/admin/pessoas/${ana.id}/cargo`, { categoria_id: c1.id })).id;
  ok(await admin.post(`/api/admin/pessoas/${ana.id}/cargo`, { categoria_id: c1.id }), 409);
  ok(await admin.post(`/api/admin/pessoas/${ana.id}/cargo`, { categoria_id: c2.id }));
  ok(await admin.post(`/api/admin/pessoas/${bruno.id}/cargo`, { categoria_id: eleicao.categorias[0].id }), 400);
  d = ok(await admin.get(url));
  assert.deepEqual([...d.pessoas[0].categorias].sort((a, b) => a - b), [c1.id, c2.id]);

  ok(await admin.put(`/api/admin/pessoas/${ana.id}`, { nome: 'Ana Souza Lima', nome_exibicao: 'Ana', descricao: 'Tesoureira' }));
  ok(await admin.put(`/api/admin/pessoas/${ana.id}`, { nome: ' bruno  LIMA ' }), 409);
  d = ok(await admin.get(url));
  assert.deepEqual(d.categorias[0].candidatos.map((c) => [c.nome, c.nome_exibicao, c.descricao]), [['Ana Souza Lima', 'Ana', 'Tesoureira']]);
  assert.equal(d.pessoas[0].categorias.length, 2);

  const movido = ok(await admin.put(`/api/admin/candidatos/${candidato}/cargo`, { categoria_id: c3.id })).id;
  ok(await admin.put(`/api/admin/candidatos/${movido}/cargo`, { categoria_id: eleicao.categorias[0].id }), 400);
  d = ok(await admin.get(url));
  assert.deepEqual(d.categorias.slice(0, 3).map((c) => c.candidatos.length), [0, 1, 1]);
  assert.equal(d.pessoas.length, 3);

  ok(await admin.del(`/api/admin/candidatos/${d.categorias[2].candidatos[0].id}`));
  assert.equal(ok(await admin.get(url)).pessoas.length, 3);
  ok(await admin.del(`/api/admin/pessoas/${ana.id}`));
  d = ok(await admin.get(url));
  assert.deepEqual([d.pessoas.length, d.categorias.flatMap((c) => c.candidatos).length], [2, 0]);

  ok(await admin.put(url, { permite_multiplos: false }));
  const [{ id: outra }] = d.pessoas;
  ok(await admin.post(`/api/admin/pessoas/${outra}/cargo`, { categoria_id: c1.id }));
  ok(await admin.post(`/api/admin/pessoas/${outra}/cargo`, { categoria_id: c2.id }), 409);
  ok(await admin.del(url));

  ok(await admin.post(`/api/admin/votacoes/${vid}/pessoas`, { nome: 'Depois do início' }), 409);
});

test('duplicação sem votos, sessões iniciadas na urna e votação de desempate', async () => {
  const copia = ok(await admin.post(`/api/admin/votacoes/${vid}/duplicar`), 201).id;
  assert.equal(ok(await admin.get(`/api/admin/votacoes/${copia}`)).pessoas.length, 6);
  assert.equal(ok(await admin.get(`/api/admin/votacoes/${copia}/painel`)).estatisticas.votos, 0);
  assert.equal(ok(await admin.get(`/api/admin/votacoes/${copia}/sessoes`)).length, 0);

  ok(await admin.post(`/api/admin/votacoes/${copia}/acao`, { acao: 'iniciar' }));
  vid = copia;
  const sessoes = new Set();
  for (const indice of [0, 1]) {
    ok(await urnaA.post('/api/urna/iniciar'));
    const { id } = (await estado(urnaA)).sessao;
    ok(await urnaA.post('/api/urna/iniciar'));
    assert.equal((await estado(urnaA)).sessao.id, id);
    sessoes.add(await votarTudo(urnaA, (c) => c.candidatos[indice].id));
    assert.equal((await estado(urnaA)).sessao, null);
  }
  assert.equal(sessoes.size, 2);
  ok(await admin.post(`/api/admin/votacoes/${vid}/encerrar`, { senha: 'senha-forte-1', confirmacao: 'ENCERRAR' }));
  assert.ok(ok(await admin.get(`/api/admin/votacoes/${vid}/resultado`)).dados.categorias.every((c) => c.empate));
  const novo = ok(await admin.post(`/api/admin/votacoes/${vid}/desempate`), 201).id;
  const d = ok(await admin.get(`/api/admin/votacoes/${novo}`));
  assert.equal(d.status, 'rascunho');
  assert.ok(d.categorias.every((c) => c.candidatos.length === 2));
});
