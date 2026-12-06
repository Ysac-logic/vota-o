import { expect, test } from '@playwright/test';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { criarApp } from '../../server/app.js';
import { RAIZ } from '../../server/config.js';
import { SENHA_DEMO, semear } from '../../scripts/demo.js';

test.describe.configure({ mode: 'serial' });

const RESOLUCOES = [[667, 375], [844, 390], [932, 430], [1024, 768], [1366, 1024], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]];
const dir = path.join(RAIZ, 'dados-teste', `e2e-${process.pid}`);
const telas = path.join(RAIZ, 'test-results-telas');
let ctx; let fechar; let servidor; let base;
let admin; let urna; let urna2; let telao;
const erros = [];

function png(largura, altura) {
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const saida = Buffer.alloc(corpo.length + 8);
    saida.writeUInt32BE(dados.length, 0);
    corpo.copy(saida, 4);
    saida.writeUInt32BE(crc32(corpo), corpo.length + 4);
    return saida;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const linhas = Buffer.alloc((largura * 3 + 1) * altura, 120);
  for (let y = 0; y < altura; y++) linhas[y * (largura * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', deflateSync(linhas)), bloco('IEND', Buffer.alloc(0))]);
}

async function pagina(browser, opcoes) {
  const contexto = await browser.newContext({ baseURL: base, ...opcoes });
  const p = await contexto.newPage();
  p.on('pageerror', (e) => erros.push(e.message));
  return p;
}

const temporarias = () => ctx.db.um('SELECT COUNT(*) n FROM escolhas_temporarias').n;
const categoria = (p, n) => expect(p.locator('.sobre')).toHaveText(`CATEGORIA 0${n} DE 08`);
const confirmar = (p) => p.locator('#confirmar');

async function centro(localizador) {
  const r = await localizador.boundingBox();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

async function segurarMouse(p, ms) {
  const c = await centro(confirmar(p));
  await p.mouse.move(c.x, c.y);
  await p.mouse.down();
  await p.waitForTimeout(ms);
  await p.mouse.up();
}

const escolher = (p, i = 0) => p.locator('.cartao-voto').nth(i).click();

async function semSobras(p, rotulo) {
  const m = await p.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, vw: innerWidth, vh: innerHeight }));
  expect(m.w, `${rotulo}: rolagem horizontal`).toBeLessThanOrEqual(m.vw);
  return m;
}

test.beforeAll(async ({ browser }) => {
  const app = criarApp({ dirDados: dir, demo: true, adminSenha: null, limiteGeral: 1e6 });
  ({ ctx, fechar } = app);
  semear(ctx);
  await new Promise((r) => (servidor = app.app.listen(0, r)));
  base = `http://127.0.0.1:${servidor.address().port}`;
  admin = await pagina(browser, { viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  urna = await pagina(browser, { viewport: { width: 1024, height: 768 }, hasTouch: true });
  urna2 = await pagina(browser, { viewport: { width: 844, height: 390 }, hasTouch: true });
  telao = await pagina(browser, { viewport: { width: 1920, height: 1080 } });
});

test.afterAll(async () => {
  for (const p of [admin, urna, urna2, telao]) await p?.context().close();
  fechar();
  servidor.closeAllConnections();
  servidor.close();
  rmSync(dir, { recursive: true, force: true });
});

test('painel: login, criação de votação e foto com recorte', async () => {
  await admin.goto('/admin');
  await admin.getByLabel('Usuário').fill('admin');
  await admin.getByLabel('Senha', { exact: true }).fill(SENHA_DEMO);
  await admin.getByRole('button', { name: 'Entrar' }).click();
  await expect(admin.locator('.destaque-votacao')).toBeVisible();

  await admin.getByRole('link', { name: 'Votações', exact: true }).click();
  await admin.getByRole('button', { name: 'Nova votação' }).click();
  await admin.getByLabel('Nome da votação').fill('Votação criada no teste');
  await admin.getByLabel('Igreja local').fill('IML Teste');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(admin.getByRole('heading', { name: 'Votação criada no teste' })).toBeVisible();

  await admin.getByRole('link', { name: 'Candidatos' }).click();
  await admin.getByRole('button', { name: 'Nova pessoa' }).click();
  await admin.getByLabel('Nome completo').fill('Candidata Com Foto');
  await admin.locator('.campo-imagem input[type=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png(900, 700) });
  await admin.getByRole('button', { name: 'Usar imagem' }).click();
  await expect(admin.locator('.previa-foto')).toHaveAttribute('src', /^data:image\/jpeg/);
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(admin.locator('.pessoa img')).toHaveAttribute('src', /^\/img\//);

  await admin.getByRole('button', { name: 'Cadastrar várias' }).click();
  await admin.getByLabel('Um nome por linha').fill('Ana Teste\nBruno Teste;Bruno\nCarlos Teste');
  await admin.locator('dialog').getByRole('button', { name: 'Cadastrar' }).click();
  await expect(admin.locator('.pessoa')).toHaveCount(4);

  // Arrastar a pessoa até o cargo e, para toque/teclado, escolher em "Colocar em…".
  const cargos = admin.locator('.cargo');
  await admin.locator('.pessoa', { hasText: 'Candidata Com Foto' }).dragTo(cargos.nth(0), { sourcePosition: { x: 110, y: 20 } });
  await expect(cargos.nth(0).locator('.cand img')).toHaveAttribute('src', /^\/img\//);
  await admin.locator('.pessoa', { hasText: 'Ana Teste' }).locator('select').selectOption({ label: 'Tesoureiro' });
  await expect(cargos.nth(1).locator('.cand')).toHaveCount(1);
  await expect(admin.locator('.pessoa', { hasText: 'Ana Teste' }).locator('.chips')).toContainText('Tesoureiro');
  await cargos.nth(1).locator('.cand').dragTo(cargos.nth(2), { sourcePosition: { x: 80, y: 15 } });
  await expect(cargos.nth(2).locator('.cand')).toHaveCount(1);
  await admin.getByRole('button', { name: 'Sem cargo', exact: true }).click();
  await expect(admin.locator('.pessoa')).toHaveCount(2);
  await admin.getByRole('button', { name: 'Todas', exact: true }).click();

  // Foto enviada direto pelo espaço do cartão.
  const bruno = admin.locator('.pessoa', { hasText: 'Bruno Teste' });
  const [escolha] = await Promise.all([admin.waitForEvent('filechooser'), bruno.locator('.foto-slot').click()]);
  await escolha.setFiles({ name: 'bruno.png', mimeType: 'image/png', buffer: png(800, 900) });
  await admin.getByRole('button', { name: 'Usar imagem' }).click();
  await expect(bruno.locator('.foto-slot img')).toHaveAttribute('src', /^\/img\//);

  // Cargos: criar, editar e excluir.
  await admin.getByRole('button', { name: 'Novo cargo' }).click();
  await admin.getByLabel('Nome do cargo').fill('Diácono');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(cargos).toHaveCount(9);
  await cargos.last().getByRole('button', { name: /^Editar cargo/ }).click();
  await admin.getByLabel('Nome do cargo').fill('Diácono Geral');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(cargos.last().locator('h3')).toHaveText('Diácono Geral');
  await cargos.last().getByRole('button', { name: /^Excluir cargo/ }).click();
  await admin.locator('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(cargos).toHaveCount(8);

  // Candidato dentro do cargo: editar e excluir.
  const cand = cargos.nth(0).locator('.cand');
  await cand.getByRole('button', { name: /^Editar/ }).click();
  await admin.getByLabel('Nome de exibição').fill('Candidata Renomeada');
  await admin.getByRole('button', { name: 'Salvar' }).click();
  await expect(cand.locator('strong')).toHaveText('Candidata Renomeada');
  await admin.screenshot({ path: `${telas}/admin-candidatos.png`, fullPage: true });
  await cand.getByRole('button', { name: /^Excluir/ }).click();
  await admin.locator('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(cargos.nth(0).locator('.cand')).toHaveCount(0);
  await expect(admin.locator('.pessoa')).toHaveCount(3);
});

test('início oficial, aparelhos livres e sessão iniciada na urna', async () => {
  await admin.locator('#votacao').selectOption({ label: 'Eleição de Oficiais (Demonstração)' });
  await admin.getByRole('link', { name: 'Dashboard' }).click();
  await admin.getByRole('button', { name: 'INICIAR VOTAÇÃO' }).click();
  await expect(admin.locator('dialog')).toContainText('bloqueados');
  await admin.locator('dialog').getByRole('button', { name: 'INICIAR VOTAÇÃO' }).click();
  await expect(admin.locator('.destaque-votacao')).toContainText('Em andamento');

  await admin.getByRole('link', { name: 'Controle de sessões' }).click();
  await admin.getByRole('button', { name: 'Urnas' }).click();
  // Sem pareamento: basta abrir o endereço da urna.
  for (const aparelho of [urna, urna2]) {
    await aparelho.goto('/urna');
    await expect(aparelho.getByText('Votação disponível')).toBeVisible();
  }
  await expect(admin.locator('article.item')).toHaveCount(2);
  await urna.screenshot({ path: `${telas}/urna-inicio.png` });

  await urna.getByRole('button', { name: 'INICIAR SESSÃO' }).click();
  await categoria(urna, 1);
});

test('confirmação de 2 segundos com mouse, teclado e toque', async () => {
  // Todos os 10 candidatos aparecem na mesma tela, sem paginação.
  await expect(urna.locator('.cartao-voto')).toHaveCount(10);
  await expect(urna.getByRole('button', { name: /OUTROS CANDIDATOS/ })).toHaveCount(0);
  await expect(confirmar(urna)).toBeDisabled();
  await escolher(urna, 9);
  await escolher(urna, 1);
  await expect(urna.locator('.cartao-voto').nth(9)).toHaveAttribute('aria-pressed', 'false');
  await expect(urna.locator('.cartao-voto').nth(1)).toHaveAttribute('aria-pressed', 'true');

  await confirmar(urna).click();
  await segurarMouse(urna, 1200);
  await expect(confirmar(urna)).toHaveAttribute('data-progresso', '0');
  expect(temporarias()).toBe(0);
  await urna.screenshot({ path: `${telas}/urna-voto.png` });
  await segurarMouse(urna, 2300);
  await expect(urna.getByText('VOTO CONFIRMADO')).toBeVisible();
  await categoria(urna, 2);
  expect(temporarias()).toBe(1);

  await escolher(urna);
  await confirmar(urna).focus();
  await urna.keyboard.down('Space');
  await urna.waitForTimeout(900);
  await urna.keyboard.up('Space');
  expect(temporarias()).toBe(1);
  await urna.keyboard.down('Space');
  await urna.waitForTimeout(2300);
  await urna.keyboard.up('Space');
  await categoria(urna, 3);

  await urna.locator('.cartao-voto').first().tap();
  const toque = await urna.context().newCDPSession(urna);
  const segurarToque = async (ms) => {
    const c = await centro(confirmar(urna));
    await toque.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [c] });
    await urna.waitForTimeout(ms);
    await toque.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await segurarToque(1000);
  await urna.waitForTimeout(1300);
  expect(temporarias()).toBe(2);
  await segurarToque(2300);
  await categoria(urna, 4);
});

test('rotação cancela a contagem e preserva a seleção', async () => {
  await escolher(urna, 2);
  const c = await centro(confirmar(urna));
  await urna.mouse.move(c.x, c.y);
  await urna.mouse.down();
  await urna.waitForTimeout(900);
  await urna.setViewportSize({ width: 390, height: 844 });
  await expect(urna.getByText('Gire seu celular')).toBeVisible();
  await urna.screenshot({ path: `${telas}/urna-retrato.png` });
  await urna.waitForTimeout(1500);
  await urna.mouse.up();
  await urna.setViewportSize({ width: 1024, height: 768 });
  await categoria(urna, 4);
  await expect(urna.locator('.cartao-voto').nth(2)).toHaveAttribute('aria-pressed', 'true');
  expect(temporarias()).toBe(3);
  await segurarMouse(urna, 2300);
  await categoria(urna, 5);
});

test('falha de conexão, nova tentativa e recuperação após recarregar', async () => {
  await escolher(urna);
  await urna.context().setOffline(true);
  await segurarMouse(urna, 2300);
  await expect(urna.getByText('ainda não foi confirmado')).toBeVisible();
  await expect(urna.getByText('VOTO CONFIRMADO')).toHaveCount(0);
  expect(temporarias()).toBe(4);
  await urna.context().setOffline(false);
  await urna.getByRole('button', { name: 'Tentar novamente' }).click({ timeout: 2000 }).catch(() => {});
  await expect(urna.locator('.sobre')).toHaveText('CATEGORIA 06 DE 08', { timeout: 15000 });
  expect(temporarias()).toBe(5);

  await urna.reload();
  await expect(urna.getByRole('heading', { name: 'Votação em andamento' })).toBeVisible();
  await urna.getByRole('button', { name: 'CONTINUAR DE ONDE PAROU' }).click();
  await categoria(urna, 6);
  for (let n = 6; n <= 8; n++) {
    await categoria(urna, n);
    if (n === 6) {
      // Ecônomo: até 3 candidatos; o quarto toque é recusado.
      await expect(urna.locator('.instrucao')).toContainText('até 3');
      for (const i of [0, 1, 2, 3]) await escolher(urna, i);
      await expect(urna.locator('.cartao-voto[aria-pressed="true"]')).toHaveCount(3);
      await expect(urna.locator('#escolhido')).toContainText('3 de 3');
      await urna.screenshot({ path: `${telas}/urna-economo.png` });
    } else await escolher(urna);
    await segurarMouse(urna, 2300);
  }
  await expect(urna.getByText('VOTAÇÃO CONCLUÍDA')).toBeVisible();
  await urna.screenshot({ path: `${telas}/urna-fim.png` });
  await expect(urna.getByRole('button', { name: 'INICIAR SESSÃO' })).toBeVisible({ timeout: 10000 });
  expect(ctx.db.um('SELECT COUNT(*) n FROM votos').n).toBe(10);
  await admin.getByRole('link', { name: 'Dashboard' }).click();
  await expect(admin.locator('.indicador', { hasText: 'Sessões concluídas' }).first().locator('strong')).toHaveText('1');
  await admin.screenshot({ path: `${telas}/admin-dashboard.png`, fullPage: true });

  // Próximo eleitor na mesma urna.
  await urna.getByRole('button', { name: 'INICIAR SESSÃO' }).click();
  await categoria(urna, 1);
});

test('início direto e compatibilidade nas 9 resoluções', async () => {
  for (const [w, h] of RESOLUCOES.slice(0, 3)) {
    await urna2.setViewportSize({ width: w, height: h });
    await semSobras(urna2, `início ${w}x${h}`);
    await expect(urna2.getByRole('button', { name: 'INICIAR SESSÃO' })).toBeInViewport({ ratio: 1 });
  }
  await urna2.screenshot({ path: `${telas}/urna-inicio-celular.png` });
  await urna2.getByRole('button', { name: 'INICIAR SESSÃO' }).click();
  await categoria(urna2, 1);
  await escolher(urna2);

  for (const [w, h] of RESOLUCOES) {
    await urna2.setViewportSize({ width: w, height: h });
    await urna2.waitForTimeout(450);
    const m = await semSobras(urna2, `voto ${w}x${h}`);
    expect(m.h).toBeLessThanOrEqual(m.vh);
    const caixas = await urna2.locator('.cartao-voto').evaluateAll((l) => l.map((e) => e.getBoundingClientRect().toJSON()));
    expect(caixas).toHaveLength(10);
    const topo = await urna2.locator('.voto-topo').boundingBox();
    const pe = await urna2.locator('.voto-pe').boundingBox();
    const rola = (await urna2.locator('.grade.rolagem').count()) > 0;
    for (const [i, c] of caixas.entries()) {
      expect(c.left, `${w}x${h}`).toBeGreaterThanOrEqual(0);
      expect(c.right, `${w}x${h}`).toBeLessThanOrEqual(w);
      expect(c.width, `${w}x${h}: cartão pequeno demais`).toBeGreaterThanOrEqual(60);
      if (!rola) {
        expect(c.top, `${w}x${h}: sobreposição no topo`).toBeGreaterThanOrEqual(topo.y + topo.height - 5);
        expect(c.bottom, `${w}x${h}: sobreposição no rodapé`).toBeLessThanOrEqual(pe.y + 1);
      }
      for (const o of caixas.slice(0, i)) {
        const separados = c.left >= o.right - 1 || c.right <= o.left + 1 || c.top >= o.bottom - 1 || c.bottom <= o.top + 1;
        expect(separados, `${w}x${h}: cartões sobrepostos`).toBe(true);
      }
    }
    await expect(confirmar(urna2)).toBeInViewport({ ratio: 1 });
    await urna2.screenshot({ path: `${telas}/voto-${w}x${h}.png` });
  }
  await urna2.setViewportSize({ width: 667, height: 375 });
  await urna2.waitForTimeout(450);
  await semSobras(urna2, 'todos 667x375');
  await expect(urna2.locator('.cartao-voto').first()).toBeInViewport({ ratio: 1 });
  await expect(urna2.locator('.cartao-voto').last()).toBeInViewport({ ratio: 1 });
  await urna2.screenshot({ path: `${telas}/urna-todos-candidatos.png` });
});

test('painel em celular vertical', async () => {
  await admin.setViewportSize({ width: 390, height: 844 });
  for (const rota of ['dashboard', 'votacoes', 'categorias', 'candidatos', 'sessoes', 'resultados', 'configuracoes', 'auditoria']) {
    await admin.goto(`/admin#/${rota}`);
    await expect(admin.locator('.esqueleto')).toHaveCount(0);
    await semSobras(admin, rota);
    if (['dashboard', 'sessoes'].includes(rota)) await admin.screenshot({ path: `${telas}/admin-movel-${rota}.png` });
  }
  await admin.setViewportSize({ width: 1366, height: 768 });
});

test('encerramento, apresentação no telão e relatório PDF', async () => {
  await telao.goto('/apresentacao');
  await telao.getByLabel('Usuário').fill('telao');
  await telao.getByLabel('Senha').fill(SENHA_DEMO);
  await telao.getByRole('button', { name: 'Entrar' }).click();
  await expect(telao.getByText('Votação em andamento')).toBeVisible();

  await admin.goto('/admin#/sessoes');
  await admin.getByRole('button', { name: 'Sessões', exact: true }).click();
  const cancelar = admin.getByRole('button', { name: 'Cancelar', exact: true });
  for (const restantes of [1, 0]) {
    await cancelar.first().click();
    await admin.locator('dialog').getByRole('button', { name: 'Cancelar sessão' }).click();
    await expect(cancelar).toHaveCount(restantes);
  }
  for (const p of [urna, urna2]) await expect(p.getByRole('button', { name: 'INICIAR SESSÃO' })).toBeVisible();

  await admin.getByRole('link', { name: 'Dashboard' }).click();
  await admin.getByRole('button', { name: 'ENCERRAR VOTAÇÃO' }).click();
  await admin.getByLabel('Digite ENCERRAR').fill('ENCERRAR');
  await admin.getByLabel('Sua senha').fill(SENHA_DEMO);
  await admin.locator('dialog').getByRole('button', { name: 'ENCERRAR VOTAÇÃO' }).click();
  await expect(admin.locator('.destaque-votacao')).toContainText('Encerrada');
  await expect(urna.getByText('Votação encerrada')).toBeVisible();

  await admin.getByRole('link', { name: 'Resultados', exact: true }).click();
  await expect(admin.getByText('Integridade verificada')).toBeVisible();
  await admin.getByRole('button', { name: 'APRESENTAR RESULTADOS' }).click();
  await expect(telao.getByText('APURAÇÃO DOS VOTOS')).toBeVisible();
  await telao.screenshot({ path: `${telas}/telao-abertura.png` });
  await expect(telao.locator('.vencedor')).toBeVisible({ timeout: 40000 });
  await telao.waitForTimeout(1600);
  await telao.screenshot({ path: `${telas}/telao-vencedor.png` });
  await telao.keyboard.press('ArrowRight');
  await expect(telao.locator('.indice')).toContainText('Categoria 2 de 8');
  await telao.keyboard.press('Space');
  await expect.poll(() => ctx.apresentacao.estado().estado.tocando).toBe(false);
  await telao.keyboard.press('ArrowLeft');
  await expect(telao.locator('.indice')).toContainText('Categoria 1 de 8');
  await expect(telao.locator('.ranking li.revelado')).toHaveCount(10, { timeout: 30000 });
  await telao.setViewportSize({ width: 1366, height: 768 });
  await telao.waitForTimeout(1600);
  await semSobras(telao, 'telão 1366');
  await telao.screenshot({ path: `${telas}/telao-ranking.png` });
  await admin.getByRole('button', { name: 'Resultado geral' }).click();
  await expect(telao.getByRole('heading', { name: 'ELEITOS' })).toBeVisible();
  await telao.setViewportSize({ width: 3840, height: 2160 });
  await telao.waitForTimeout(1500);
  await semSobras(telao, 'telão 4K');
  await telao.screenshot({ path: `${telas}/telao-geral.png` });

  await admin.getByRole('link', { name: 'Relatórios' }).click();
  await admin.getByRole('button', { name: /Emitir relatório/ }).click();
  const [download] = await Promise.all([admin.waitForEvent('download'), admin.getByRole('link', { name: 'Baixar' }).click()]);
  const arquivo = path.join(telas, 'relatorio.pdf');
  await download.saveAs(arquivo);
  expect(readFileSync(arquivo).subarray(0, 5).toString()).toBe('%PDF-');

  // Votação encerrada: aviso claro e atalho para a votação em rascunho.
  await admin.goto('/admin#/candidatos');
  await expect(admin.getByText('já foi encerrada')).toBeVisible();
  await admin.getByRole('button', { name: /^Abrir "Votação criada no teste"/ }).click();
  await expect(admin.getByRole('button', { name: 'Nova pessoa' })).toBeVisible();
  expect(erros).toEqual([]);
});
