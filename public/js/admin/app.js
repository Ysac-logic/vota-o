import { api, html, icone, logoDe, ouvir, pintar } from '../comum.js';
import { estado, pode, votacaoAtual, selecionar, chamar, aviso, vazio, fmt } from './nucleo.js';
import { paginasEleicao } from './eleicao.js';
import { sessoes } from './operacao.js';
import { resultados, relatorios, historico } from './apuracao.js';
import { alterarSenha, paginasSistema } from './sistema.js';

const PAGINAS = { ...paginasEleicao, sessoes, resultados, relatorios, historico, ...paginasSistema };
const raiz = document.querySelector('#app');
let sequencia = 0;
let logo = null;

const permitidas = () => Object.entries(PAGINAS).filter(([, p]) => pode(p.permissao));
const rota = () => {
  const r = location.hash.slice(2);
  return permitidas().some(([k]) => k === r) ? r : 'dashboard';
};

function telaLogin() {
  pintar(raiz, html`<main class="login">
    <section class="login-marca"><img src="${logoDe(logo)}" alt="Logo da Igreja Metodista Livre"><h1>Votação eletrônica</h1><p>Igreja Metodista Livre</p></section>
    <form class="login-form"><h2>Acesso administrativo</h2>
      <label class="campo">Usuário<input name="login" autocomplete="username" required autofocus></label>
      <label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" required></label>
      <label class="marcar"><input type="checkbox" id="mostrar"> Mostrar senha</label>
      <p class="erro" role="alert"></p>
      <button class="btn btn-primario btn-grande">Entrar</button>
    </form></main>`);
  const form = raiz.querySelector('form');
  form.querySelector('#mostrar').onchange = (e) => (form.elements.senha.type = e.target.checked ? 'text' : 'password');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const b = form.querySelector('.btn');
    b.disabled = true;
    try {
      estado.eu = await api('/api/auth/entrar', { metodo: 'POST', corpo: { login: form.elements.login.value, senha: form.elements.senha.value } });
      montar();
    } catch (erro) {
      form.querySelector('.erro').textContent = erro.message;
      b.disabled = false;
    }
  };
}

function montar() {
  if (!pode('painel.ver')) return location.assign('/apresentacao');
  pintar(raiz, html`<a class="pular" href="#conteudo">Ir para o conteúdo</a>
    <div class="estrutura">
      <aside class="lateral">
        <div class="lateral-marca"><img src="${logoDe(logo)}" alt=""><div><strong>Votação IML</strong><span>Painel administrativo</span></div></div>
        <nav aria-label="Menu principal">${permitidas().map(([k, p]) => html`<a href="#/${k}" data-rota="${k}">${icone(p.icone)}<span>${p.titulo}</span></a>`)}</nav>
        <div class="lateral-pe"><p><strong>${estado.eu.usuario.nome}</strong><span>${estado.eu.usuario.login}</span></p>
          <button class="btn btn-fantasma btn-pequeno" id="senha">Alterar senha</button>
          <button class="btn btn-fantasma btn-pequeno" id="sair">${icone('sair')} Sair</button></div>
      </aside>
      <button class="veu" aria-label="Fechar menu"></button>
      <div class="principal">
        <header class="topo">
          <button class="btn btn-pequeno menu" aria-label="Abrir menu">${icone('menu')}</button>
          <h1 id="titulo"></h1>
          <label class="seletor"><span class="sr-only">Votação selecionada</span><select id="votacao"></select></label>
          <span class="rede" role="status"><span class="ponto"></span><span class="rede-texto">Conectando…</span></span>
        </header>
        <main id="conteudo" tabindex="-1"></main>
      </div>
    </div>
    <div id="avisos" aria-live="polite"></div>`);

  const estrutura = raiz.querySelector('.estrutura');
  const conteudo = raiz.querySelector('#conteudo');
  raiz.querySelector('.menu').onclick = () => estrutura.classList.add('aberta');
  raiz.querySelector('.veu').onclick = () => estrutura.classList.remove('aberta');
  raiz.querySelector('#senha').onclick = alterarSenha;
  raiz.querySelector('#sair').onclick = async () => {
    await chamar('/auth/sair', {});
    location.reload();
  };
  raiz.querySelector('#votacao').onchange = (e) => {
    selecionar(e.target.value);
    atualizar(true);
  };
  conteudo.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b || b.disabled) return;
    const acao = PAGINAS[rota()].acoes?.[b.dataset.acao];
    if (!acao) return;
    b.disabled = true;
    try {
      await acao(b.dataset);
      await atualizar();
    } catch (erro) {
      aviso(erro.message, 'erro');
    } finally {
      b.disabled = false;
    }
  });
  addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#/')) return;
    estrutura.classList.remove('aberta');
    atualizar(true).then(() => conteudo.focus({ preventScroll: true }));
  });

  estado.atualizar = atualizar;
  ouvir('/api/admin/eventos', () => atualizar(), (online) => {
    const rede = raiz.querySelector('.rede');
    rede.classList.toggle('on', online);
    rede.querySelector('.rede-texto').textContent = online ? 'Ao vivo' : 'Sem conexão';
  });
  setInterval(() => atualizar(), 20000);
  setInterval(() => {
    document.querySelectorAll('[data-desde]').forEach((el) => {
      el.textContent = fmt.duracao((Number(el.dataset.ate) || Date.now() + (estado.deslocamento ?? 0)) - Number(el.dataset.desde));
    });
  }, 1000);
  atualizar(true);
}

async function atualizar(nova = false) {
  const n = ++sequencia;
  const chave = rota();
  const p = PAGINAS[chave];
  const conteudo = raiz.querySelector('#conteudo');
  if (nova) pintar(conteudo, html`<div class="esqueleto" aria-label="Carregando"><span></span><span></span><span></span></div>`);
  raiz.querySelector('#titulo').textContent = p.titulo;
  raiz.querySelectorAll('[data-rota]').forEach((a) => a.setAttribute('aria-current', a.dataset.rota === chave ? 'page' : 'false'));
  try {
    estado.votacoes = await chamar('/admin/votacoes');
    if (!votacaoAtual()) {
      const v = estado.votacoes.find((x) => ['andamento', 'pausada'].includes(x.status)) ?? estado.votacoes[0];
      estado.votacaoId = v?.id ?? null;
    }
    const pagina = p.precisaVotacao && !votacaoAtual()
      ? vazio('Nenhuma votação criada', 'Comece criando uma votação.', pode('votacoes.gerir') && html`<a class="btn btn-primario" href="#/votacoes">Criar votação</a>`)
      : await p.render();
    if (n !== sequencia) return;
    // Não redesenha no meio de um arrasto; recarrega ao terminar.
    if (Date.now() - estado.arrastando < 15000) {
      estado.adiado = true;
      return;
    }

    const seletor = raiz.querySelector('#votacao');
    if (document.activeElement !== seletor) {
      pintar(seletor, estado.votacoes.map((v) => html`<option value="${v.id}">${v.nome}</option>`));
      seletor.value = estado.votacaoId ?? '';
    }
    seletor.parentElement.hidden = !estado.votacoes.length;

    // Preserva o que o usuário está preenchendo durante atualizações em tempo real.
    const guardados = [...conteudo.querySelectorAll('[data-manter]')].map((el) => [el.id, el.value, el === document.activeElement]);
    const rolagem = [...conteudo.querySelectorAll('.abas')].map((el) => el.scrollLeft);
    const listas = [...conteudo.querySelectorAll('[data-rolagem]')].map((el) => el.scrollTop);
    pintar(conteudo, pagina);
    conteudo.querySelectorAll('[data-rolagem]').forEach((el, i) => (el.scrollTop = listas[i] ?? 0));
    for (const [id, valor, focado] of guardados) {
      const el = conteudo.querySelector(`#${id}`);
      if (!el) continue;
      if (el.tagName !== 'SELECT' || [...el.options].some((o) => o.value === valor)) el.value = valor;
      if (focado) el.focus();
    }
    conteudo.querySelectorAll('.abas').forEach((el, i) => (el.scrollLeft = rolagem[i] ?? 0));
    p.depois?.(conteudo);
  } catch (e) {
    if (n === sequencia && nova) pintar(conteudo, vazio('Não foi possível carregar', e.message, html`<button class="btn btn-primario" id="tentar">Tentar novamente</button>`));
    conteudo.querySelector('#tentar')?.addEventListener('click', () => atualizar(true));
  }
}

try {
  logo = (await api('/api/publico/info')).logo_id;
} catch { /* usa a marca padrão */ }
try {
  estado.eu = await api('/api/auth/eu');
  montar();
} catch {
  telaLogin();
}
