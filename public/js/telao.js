import { api, html, icone, logoDe, fotoDe, fmt, ouvir, pintar } from './comum.js';
import { sons } from './som.js';
import { confetes, particulas } from './efeitos.js';

const palco = document.querySelector('#palco');
const controles = document.querySelector('#controles');
const faixa = document.querySelector('#conexao');
let eu = null;
let dados = null;
let chave = '';
let passoAnterior = 0;
let pararParticulas = null;

const chamar = (url, corpo) => api(url, corpo === undefined ? {} : { metodo: 'POST', corpo, cabecalhos: { 'x-csrf-token': eu.csrf } });
const podeSom = () => dados?.estado.audio && !sons.bloqueado();

async function carregar() {
  try {
    dados = await chamar('/api/telao/estado');
    faixa.hidden = true;
  } catch (e) {
    if (e.status === 401) return palco.querySelector('.entrar') || telaLogin();
    faixa.hidden = false;
    return;
  }
  desenhar();
}

function desenhar() {
  const { estado, resultado, votacao } = dados;
  const nova = JSON.stringify([estado.fase, estado.indice, estado.rodada, estado.votacao_id, votacao]);
  if (nova !== chave) {
    chave = nova;
    passoAnterior = 0;
    pararParticulas?.();
    pararParticulas = null;
    confetes.parar();
    if (estado.fase === 'abertura') telaAbertura(resultado);
    else if (estado.fase === 'categoria') telaCategoria(resultado, estado.indice);
    else if (estado.fase === 'geral') telaGeral(resultado);
    else telaEspera(votacao);
  }
  if (estado.fase === 'categoria') revelar(resultado.categorias[estado.indice], estado.passo);
  desenharControles();
}

function telaEspera(v) {
  const aberta = ['andamento', 'pausada'].includes(v?.status);
  pintar(palco, html`<section class="centro">
    <img class="marca" src="${logoDe(v?.logo_id)}" alt="Logo da Igreja Metodista Livre">
    <p class="sobre">${v?.igreja ?? 'Igreja Metodista Livre'}</p>
    <h1>${v?.nome ?? 'Apresentação de resultados'}</h1>
    <p class="sub">${aberta ? 'Votação em andamento. Os resultados serão exibidos somente após o encerramento oficial.' : 'Aguardando o início da apresentação.'}</p>
  </section>`);
}

function telaAbertura(r) {
  pintar(palco, html`<canvas class="particulas"></canvas><section class="centro">
    <img class="marca flutua" src="${logoDe(r.votacao.logo_id)}" alt="Logo da Igreja Metodista Livre">
    <h1 class="apuracao">APURAÇÃO DOS VOTOS</h1>
    <p class="sub">Consolidando os resultados da votação...</p>
    <div class="carga"><span></span></div>
  </section>`);
  pararParticulas = particulas(palco.querySelector('canvas'));
}

const MEDALHA = { eleito: 'ELEITO', empate: 'EMPATE' };

function telaCategoria(r, indice) {
  const c = r.categorias[indice];
  const total = c.candidatos.length;
  const colunas = total > 14 ? 3 : total > 7 ? 2 : 1;
  const linhas = Math.ceil(total / colunas);
  pintar(palco, html`<section class="categoria">
    <header>
      <img src="${logoDe(r.votacao.logo_id)}" alt="">
      <div><p class="sobre">RESULTADO OFICIAL</p><h1>${c.nome}</h1></div>
      <p class="indice">Categoria ${indice + 1} de ${r.categorias.length}<br><span>${c.total} voto(s) válido(s)</span></p>
    </header>
    <div class="disputa colunas-${colunas}">
      <ol class="ranking" style="--linhas:${linhas};--colunas:${colunas}">
        ${c.candidatos.map((x) => html`<li class="${x.situacao}">
          <span class="posicao">${x.posicao}º</span>
          <img src="${fotoDe(x.foto_id)}" alt="">
          <div class="dados">
            <div class="topo"><strong>${x.nome_exibicao}</strong><span><b data-votos="${x.votos}">0</b> voto(s) · ${fmt.pct(x.percentual)}</span></div>
            <div class="barra"><span style="--pct:${x.percentual / 100}"></span></div>
          </div>
        </li>`)}
      </ol>
      <aside id="destaque" aria-live="polite"><div class="misterio">${icone('trofeu')}<p>Revelando a classificação…</p></div></aside>
    </div>
  </section>`);
}

function contar(el, alvo) {
  const inicio = performance.now();
  const passo = (agora) => {
    const p = Math.min(1, (agora - inicio) / 1100);
    el.textContent = Math.round(alvo * (1 - (1 - p) ** 3));
    if (p < 1) requestAnimationFrame(passo);
    else el.textContent = alvo;
  };
  requestAnimationFrame(passo);
}

// Revela do último colocado até o primeiro.
function revelar(categoria, passo) {
  const itens = [...palco.querySelectorAll('.ranking li')];
  let novos = 0;
  itens.forEach((li, i) => {
    if (i < itens.length - passo || li.classList.contains('revelado')) return;
    li.classList.add('revelado');
    contar(li.querySelector('[data-votos]'), Number(li.querySelector('[data-votos]').dataset.votos));
    novos++;
  });
  if (passo >= itens.length && !palco.querySelector('#destaque .vencedor')) mostrarDestaque(categoria);
  else if (novos && passo > passoAnterior && podeSom()) sons.revelar();
  passoAnterior = passo;
}

function mostrarDestaque(c) {
  const eleitos = c.candidatos.filter((x) => x.situacao === 'eleito');
  const empatados = c.candidatos.filter((x) => x.situacao === 'empate');
  const mostrar = c.empate ? [...eleitos, ...empatados] : eleitos;
  const aside = palco.querySelector('#destaque');
  if (!mostrar.length) {
    pintar(aside, html`<div class="vencedor empate"><h2>SEM VOTOS VÁLIDOS</h2></div>`);
    return;
  }
  pintar(aside, html`<div class="vencedor ${c.empate ? 'empate' : ''} quantos-${Math.min(mostrar.length, 4)}">
    ${!c.empate && html`<div class="trofeu">${icone('trofeu')}</div>`}
    <h2>${c.empate ? 'EMPATE — AGUARDANDO DESEMPATE' : eleitos.length > 1 ? 'ELEITOS' : 'ELEITO'}</h2>
    <div class="premiados">
      ${mostrar.map((x) => html`<figure>
        <img src="${fotoDe(x.foto_id)}" alt="">
        <figcaption><strong>${x.nome_exibicao}</strong><span>${x.votos} voto(s) · ${fmt.pct(x.percentual)}</span>
        ${c.empate && html`<em>${MEDALHA[x.situacao]}</em>`}${x.desempate && html`<small>Desempate por ${x.desempate}</small>`}</figcaption>
      </figure>`)}
    </div>
  </div>`);
  if (!c.empate) {
    confetes.soltar();
    if (podeSom()) sons.celebrar();
  }
}

function telaGeral(r) {
  const cartoes = r.categorias.flatMap((c) => {
    const eleitos = c.candidatos.filter((x) => x.situacao === 'eleito').map((x) => ({ cargo: c.nome, x }));
    if (c.empate) eleitos.push({ cargo: c.nome, x: null, rotulo: 'EMPATE — AGUARDANDO DESEMPATE' });
    return eleitos.length ? eleitos : [{ cargo: c.nome, x: null, rotulo: 'Sem eleito' }];
  });
  const colunas = cartoes.length > 15 ? 6 : cartoes.length > 10 ? 5 : cartoes.length > 3 ? 4 : cartoes.length;
  const e = r.estatisticas;
  pintar(palco, html`<section class="geral">
    <header><img src="${logoDe(r.votacao.logo_id)}" alt=""><div><p class="sobre">${r.votacao.igreja} · ${r.votacao.nome}</p><h1>ELEITOS</h1></div></header>
    <div class="eleitos" style="--colunas:${colunas};--linhas:${Math.ceil(cartoes.length / colunas)}">
      ${cartoes.map(({ cargo, x, rotulo }, i) => html`<article style="animation-delay:${i * 90}ms" class="${x ? '' : 'sem'}">
        ${x && html`<img src="${fotoDe(x.foto_id)}" alt="">`}
        <div><p class="cargo">${cargo}</p><strong>${x ? x.nome_exibicao : rotulo}</strong>${x && html`<span>${x.votos} voto(s) · ${fmt.pct(x.percentual)}</span>`}</div>
      </article>`)}
    </div>
    <dl>
      ${[['Participantes', e.participantes], ['Votos', e.votos], ['Categorias', e.categorias], ['Duração', fmt.duracao(e.duracaoMs)], ['Data', fmt.data(r.votacao.data)], ['Igreja', r.votacao.igreja]]
        .map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}
    </dl>
  </section>`);
}

function desenharControles() {
  if (!eu.permissoes.includes('apresentacao.controlar')) return;
  const e = dados.estado;
  const ativo = Boolean(e.votacao_id);
  const botao = (cmd, nome, rotulo, desligado = !ativo) => html`<button class="btn" data-comando="${cmd}" ${desligado ? 'disabled' : ''} title="${rotulo}">${icone(nome)}<span>${rotulo}</span></button>`;
  const foco = document.activeElement?.dataset?.comando;
  pintar(controles, html`
    ${botao('anterior', 'esquerda', 'Anterior')}
    ${botao('alternar', e.tocando ? 'pausar' : 'tocar', e.tocando ? 'Pausar' : 'Reproduzir')}
    ${botao('proxima', 'direita', 'Próxima')}
    ${botao('repetir', 'repetir', 'Repetir')}
    ${botao(e.modo === 'auto' ? 'manual' : 'auto', 'relogio', e.modo === 'auto' ? 'Automático' : 'Manual')}
    ${botao('geral', 'lista', 'Resultado geral')}
    ${botao('audio', e.audio ? 'som' : 'mudo', e.audio ? (sons.bloqueado() ? 'Ativar som aqui' : 'Áudio ligado') : 'Áudio desligado', false)}
    <button class="btn" data-local="cheia">${icone('tela')}<span>Tela cheia</span></button>`);
  if (foco) controles.querySelector(`[data-comando="${foco}"]`)?.focus();
}

async function comandar(comando) {
  try {
    await chamar('/api/telao/comando', { comando });
    await carregar();
  } catch (e) {
    faixa.textContent = e.message;
    faixa.hidden = false;
  }
}

const telaCheia = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

controles.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const bloqueado = sons.bloqueado();
  sons.liberar();
  if (b.dataset.local) return telaCheia();
  if (b.dataset.comando === 'audio' && dados.estado.audio && bloqueado) return setTimeout(desenharControles, 150);
  comandar(b.dataset.comando);
});

document.addEventListener('keydown', (e) => {
  if (!dados || e.target.matches('input')) return;
  if (e.key === 'f' || e.key === 'F') return telaCheia();
  if (!eu?.permissoes.includes('apresentacao.controlar') || !dados.estado.votacao_id) return;
  const comando = { ArrowRight: 'proxima', ArrowDown: 'proxima', PageDown: 'proxima', ArrowLeft: 'anterior', ArrowUp: 'anterior', PageUp: 'anterior', ' ': 'alternar', r: 'repetir' }[e.key];
  if (!comando) return;
  e.preventDefault();
  sons.liberar();
  if (!e.repeat) comandar(comando);
});

let ocioso;
function mostrarControles() {
  document.body.classList.remove('ocioso');
  clearTimeout(ocioso);
  ocioso = setTimeout(() => document.body.classList.add('ocioso'), 3500);
}
for (const tipo of ['mousemove', 'pointerdown', 'focusin']) addEventListener(tipo, mostrarControles);
addEventListener('pointerdown', () => sons.liberar(), { once: true });
mostrarControles();

function telaLogin(mensagem = '') {
  chave = '';
  pintar(controles, '');
  pintar(palco, html`<section class="centro"><form class="entrar">
    <h2>Tela de apresentação</h2>
    <label class="campo">Usuário<input name="login" autocomplete="username" required></label>
    <label class="campo">Senha<input name="senha" type="password" autocomplete="current-password" required></label>
    <p class="erro" role="alert">${mensagem}</p>
    <button class="btn btn-primario btn-grande">Entrar</button>
  </form></section>`);
  palco.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    sons.liberar();
    try {
      eu = await api('/api/auth/entrar', { metodo: 'POST', corpo: Object.fromEntries(new FormData(e.target)) });
      iniciar();
    } catch (erro) {
      telaLogin(erro.message);
    }
  });
}

let parar = null;
function iniciar() {
  if (!eu.permissoes.includes('apresentacao.ver')) return telaLogin('Este usuário não tem acesso à apresentação.');
  parar?.();
  parar = ouvir('/api/telao/eventos', carregar, (online) => { if (!online) faixa.hidden = false; });
  carregar();
  setInterval(carregar, 10000);
}

try {
  eu = await api('/api/auth/eu');
  iniciar();
} catch {
  telaLogin();
}
