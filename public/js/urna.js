import { api, html, icone, logoDe, fotoDe, ouvir, pintar } from './comum.js';
import { sons } from './som.js';
import { segurar } from './segurar.js';

const tela = document.querySelector('#tela');
const camada = document.querySelector('#camada');
const faixa = document.querySelector('#conexao');

let dados = null;
let modo = 'carregando';
let assinatura = '';
let escolhas = [];
let retomada = false;
let pedirReinicio = false;
let erro = '';
let travado = false;
let botaoSegurar = null;

const chamar = (url, corpo) => api(`/api/urna/${url}`, corpo === undefined ? { tempo: 8000 }
  : { metodo: 'POST', corpo, cabecalhos: { 'x-urna': '1' }, tempo: 8000 });

function conexao(online) {
  faixa.hidden = online;
}

function aplicar(novo) {
  const anterior = dados?.sessao;
  dados = novo;
  const s = novo.sessao;
  if (s?.id !== anterior?.id || s?.categoria?.id !== anterior?.categoria?.id) {
    escolhas = [];
  }
  // Sessão já com votos confirmados ao abrir a página: o eleitor escolhe continuar ou reiniciar.
  if (!s) retomada = false;
  else if (s.feitas === 0) retomada = true;
  modo = !s?.categoria ? 'inicio' : retomada ? 'voto' : 'retomar';
  desenhar();
}

async function carregar() {
  if (travado) return;
  try {
    const novo = await chamar('estado');
    conexao(true);
    if (!travado) aplicar(novo);
  } catch {
    conexao(false);
  }
}

function desenhar(forcar = false) {
  const nova = JSON.stringify([modo, dados?.urna, dados?.votacao, dados?.logo_id, dados?.sessao?.id, dados?.sessao?.categoria?.id]);
  if (!forcar && nova === assinatura) return;
  assinatura = nova;
  botaoSegurar?.destruir();
  botaoSegurar = null;
  observador?.disconnect();
  tela.className = `modo-${modo === 'retomar' ? 'inicio' : modo}`;
  ({ inicio: telaInicio, retomar: telaRetomar, voto: telaVoto })[modo]?.();
}

const SITUACAO = {
  andamento: ['Votação disponível', 'verde'], pausada: ['Votação pausada', 'ambar'],
  aguardando: ['Aguardando o início da votação', 'azul'], encerrada: ['Votação encerrada', 'cinza']
};

function telaInicio() {
  const v = dados.votacao;
  const [rotulo, cor] = SITUACAO[v?.status] ?? ['Nenhuma votação disponível', 'cinza'];
  pintar(tela, html`
    <div class="centro">
      <img class="marca" src="${logoDe(dados.logo_id)}" alt="Logo da Igreja Metodista Livre">
      <p class="igreja">${v?.igreja ?? 'Igreja Metodista Livre'}</p>
      <h1>${v?.nome ?? 'Urna eletrônica'}</h1>
      <p class="situacao situacao-${cor}" role="status"><span></span>${rotulo}</p>
      <p class="boas-vindas">Bem-vindo! Sua participação é muito importante.</p>
      <button class="btn btn-primario btn-urna" data-acao="comecar" ${v?.status === 'andamento' ? '' : 'disabled'}>INICIAR SESSÃO</button>
      <p class="erro" role="alert">${erro}</p>
    </div>
    <footer class="pe"><span>${dados.urna.nome}</span><button class="btn btn-fantasma" data-acao="telacheia">${icone('tela')} Tela cheia</button></footer>`);
}

function telaRetomar() {
  const s = dados.sessao;
  pintar(tela, html`
    <div class="centro">
      <img class="marca" src="${logoDe(dados.logo_id)}" alt="Logo da Igreja Metodista Livre">
      <p class="igreja">${dados.votacao?.igreja ?? 'Igreja Metodista Livre'}</p>
      <h1>Votação em andamento</h1>
      <p class="situacao situacao-azul" role="status"><span></span>Parou na categoria ${s.categoria.indice + 1} de ${s.total}: ${s.categoria.nome}</p>
      <div class="duplo">
        <button class="btn btn-primario btn-urna" data-acao="continuar">CONTINUAR DE ONDE PAROU</button>
        <button class="btn btn-urna ${pedirReinicio ? 'btn-perigo' : ''}" data-acao="reiniciar">${pedirReinicio ? 'TOQUE DE NOVO PARA REINICIAR' : 'REINICIAR DO COMEÇO'}</button>
      </div>
      <p class="erro" role="alert">${erro}</p>
    </div>
    <footer class="pe"><span>${dados.urna.nome}</span></footer>`);
}

const visiveis = () => ({ todos: dados.sessao.categoria.candidatos });

const cartao = (c) => html`
  <button class="cartao-voto" data-candidato="${c.id}" aria-pressed="${escolhas.includes(c.id)}">
    <img src="${fotoDe(c.foto_id)}" alt="" draggable="false">
    <span class="nome">${c.nome_exibicao}</span>
    <span class="marcado">${icone('check')}</span>
  </button>`;

function telaVoto() {
  const s = dados.sessao;
  const c = s.categoria;
  const feito = (s.feitas / s.total) * 100;
  const faltam = s.total - s.feitas;
  pintar(tela, html`
    <header class="voto-topo">
      <img class="marca-mini" src="${logoDe(dados.logo_id)}" alt="">
      <div class="voto-titulo">
        <p class="sobre">CATEGORIA ${String(c.indice + 1).padStart(2, '0')} DE ${String(s.total).padStart(2, '0')}</p>
        <h1 tabindex="-1">${c.nome}</h1>
        <p class="instrucao">${c.max > 1 ? `Selecione até ${c.max} candidatos de sua preferência.` : 'Selecione o candidato de sua preferência.'}</p>
      </div>
      <div class="andamento">
        <p>Categoria ${c.indice + 1} de ${s.total} — ${feito.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% concluído</p>
        <div class="trilho" role="progressbar" aria-valuemin="0" aria-valuemax="${s.total}" aria-valuenow="${s.feitas}"><span style="width:${feito}%"></span></div>
        <p class="menor">${s.feitas} concluída(s) · faltam ${faltam}</p>
      </div>
    </header>
    <main id="area"></main>
    <footer class="voto-pe">
      <div class="escolhido" aria-live="polite" id="escolhido"></div>
      <button class="segurar" id="confirmar" disabled>
        <span class="segurar-titulo">${icone('check')} CONFIRMAR VOTO</span>
        <span class="segurar-ajuda">Segure por 2 segundos para confirmar</span>
      </button>
    </footer>`);
  botaoSegurar = segurar(tela.querySelector('#confirmar'), { aoConfirmar: confirmarVoto });
  desenharArea();
  desenharEscolha();
}

// Todos os candidatos ficam na mesma tela: o cartão encolhe na proporção da área disponível.
const RAZAO_MAX = 1.6; // altura / largura do cartão
const RAZAO_MIN = 0.8;
const LARGURA_MIN = 64; // abaixo disso (largura ou altura) a grade rola em vez de espremer
const ALTURA_MIN = 76;
const FOLGA = 12; // espaço para a moldura e a elevação do cartão marcado
let observador = null;

function ajustarGrade() {
  const grade = tela.querySelector('.grade');
  const n = grade?.children.length;
  if (!n) return;
  const vao = parseFloat(getComputedStyle(grade).columnGap) || 0;
  const largura = grade.clientWidth - FOLGA;
  const altura = grade.clientHeight - FOLGA;
  let melhor = null;
  for (let col = 1; col <= n; col++) {
    const lin = Math.ceil(n / col);
    let w = (largura - (col - 1) * vao) / col;
    let h = (altura - (lin - 1) * vao) / lin;
    if (h > w * RAZAO_MAX) h = w * RAZAO_MAX;
    else if (h < w * RAZAO_MIN) w = h / RAZAO_MIN;
    if (!melhor || w * h > melhor.w * melhor.h) melhor = { w, h };
  }
  const rola = melhor.w < LARGURA_MIN || melhor.h < ALTURA_MIN;
  if (rola) {
    const col = Math.max(1, Math.floor((largura + vao) / (LARGURA_MIN + vao)));
    const w = (largura - (col - 1) * vao) / col;
    melhor = { w, h: w * 1.3 };
  }
  grade.classList.toggle('rolagem', rola);
  grade.style.setProperty('--cw', `${Math.floor(melhor.w)}px`);
  grade.style.setProperty('--ch', `${Math.floor(melhor.h)}px`);
}

function desenharArea() {
  pintar(tela.querySelector('#area'), html`<div class="grade">${visiveis().todos.map(cartao)}</div>`);
  ajustarGrade();
  observador?.disconnect();
  observador = new ResizeObserver(ajustarGrade);
  observador.observe(tela.querySelector('.grade'));
}

function alternar(id) {
  const max = dados.sessao.categoria.max;
  if (max === 1) escolhas = [id];
  else if (escolhas.includes(id)) escolhas = escolhas.filter((x) => x !== id);
  else if (escolhas.length < max) escolhas = [...escolhas, id];
  else alerta(`Você já escolheu ${max} candidatos. Toque em um deles para desmarcar.`);
}

function desenharEscolha() {
  const max = dados.sessao.categoria.max;
  const { todos } = visiveis();
  const marcados = escolhas.map((id) => todos.find((x) => x.id === id)).filter(Boolean);
  const alvo = tela.querySelector('#escolhido');
  alvo.classList.toggle('multi', max > 1);
  pintar(alvo, !marcados.length
    ? html`<div><strong class="pendente">${max > 1 ? `Toque em até ${max} candidatos` : 'Toque em um candidato'}</strong></div>`
    : max === 1
      ? html`<img src="${fotoDe(marcados[0].foto_id)}" alt=""><div><span>Selecionado</span><strong>${marcados[0].nome_exibicao}</strong></div>`
      : html`${marcados.map((c) => html`<img src="${fotoDe(c.foto_id)}" alt="">`)}<div><span>Selecionados: ${marcados.length} de ${max}</span><strong>${marcados.map((c) => c.nome_exibicao).join(', ')}</strong></div>`);
  tela.querySelectorAll('[data-candidato]').forEach((b) => b.setAttribute('aria-pressed', escolhas.includes(Number(b.dataset.candidato))));
  tela.querySelector('#confirmar').disabled = !marcados.length;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function confirmarVoto() {
  if (travado || !escolhas.length) return;
  travado = true;
  const envio = { sessao: dados.sessao.id, categoria: dados.sessao.categoria.id, candidatos: escolhas };
  pintar(camada, html`<div class="camada camada-envio" role="status"><span class="giro"></span><p>Registrando seu voto…</p></div>`);
  let resposta;
  while (!resposta) {
    try {
      resposta = await chamar('voto', envio);
    } catch (e) {
      if (!e.rede) {
        pintar(camada, '');
        travado = false;
        alerta(e.message);
        assinatura = '';
        return carregar();
      }
      conexao(false);
      await aguardarNovaTentativa();
    }
  }
  conexao(true);
  if (!resposta.repetido) sons.confirmar();
  pintar(camada, html`<div class="camada camada-ok" role="status"><div class="selo-ok">${icone('check')}</div><p>VOTO CONFIRMADO</p></div>`);
  await espera(1400);
  if (resposta.concluida) return telaFim();
  travado = false;
  pintar(camada, '');
  await carregar();
  tela.querySelector('.voto-titulo h1')?.focus();
}

// Nunca avança sem a resposta do servidor; o reenvio é idempotente.
function aguardarNovaTentativa() {
  pintar(camada, html`<div class="camada camada-falha" role="alertdialog" aria-labelledby="titulo-falha">
    ${icone('semrede')}<h2 id="titulo-falha">Falha de conexão</h2>
    <p>Seu voto <strong>ainda não foi confirmado</strong>. Aguarde ou chame o mesário.</p>
    <button class="btn btn-primario btn-urna" id="repetir">Tentar novamente</button></div>`);
  return new Promise((resolver) => {
    const seguir = () => {
      clearTimeout(relogio);
      removeEventListener('online', seguir);
      pintar(camada, html`<div class="camada camada-envio" role="status"><span class="giro"></span><p>Tentando novamente…</p></div>`);
      resolver();
    };
    const relogio = setTimeout(seguir, 5000);
    addEventListener('online', seguir);
    camada.querySelector('#repetir').onclick = seguir;
  });
}

async function telaFim() {
  sons.finalizar();
  dados.sessao = null;
  escolhas = [];
  retomada = false;
  pintar(tela, '');
  pintar(camada, html`<div class="camada camada-fim" role="status">
    <img class="marca" src="${logoDe(dados.logo_id)}" alt="Logo da Igreja Metodista Livre">
    <div class="selo-ok">${icone('check')}</div>
    <h1>VOTAÇÃO CONCLUÍDA</h1>
    <p>Seu voto foi registrado com sucesso. Obrigado pela sua participação!</p>
    <div class="contagem"><span></span></div></div>`);
  await espera(5000);
  pintar(camada, '');
  travado = false;
  modo = 'inicio';
  assinatura = '';
  desenhar();
  await carregar();
}

function alerta(mensagem) {
  const a = document.querySelector('#alerta');
  a.textContent = mensagem;
  a.hidden = false;
  clearTimeout(alerta.relogio);
  alerta.relogio = setTimeout(() => (a.hidden = true), 5000);
}

async function telaCheia() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch { /* navegador sem suporte: a camada de rotação continua valendo */ }
  navigator.wakeLock?.request('screen').catch(() => {});
}

const ACOES = {
  async comecar() {
    sons.liberar();
    telaCheia();
    erro = '';
    travado = true;
    try {
      const novo = await chamar('iniciar', {});
      travado = false;
      aplicar(novo);
    } catch (e) {
      travado = false;
      erro = e.message;
      desenhar(true);
    }
  },
  continuar() {
    pedirReinicio = false;
    erro = '';
    retomada = true;
    modo = 'voto';
    desenhar();
  },
  async reiniciar() {
    if (!pedirReinicio) {
      pedirReinicio = true;
      setTimeout(() => { if (pedirReinicio && modo === 'retomar') { pedirReinicio = false; desenhar(true); } }, 5000);
      return desenhar(true);
    }
    pedirReinicio = false;
    erro = '';
    travado = true;
    try {
      const novo = await chamar('reiniciar', {});
      travado = false;
      retomada = true;
      aplicar(novo);
    } catch (e) {
      travado = false;
      erro = e.message;
      desenhar(true);
    }
  },
  telacheia: telaCheia,
};

tela.addEventListener('click', (e) => {
  const alvo = e.target.closest('button');
  if (!alvo || alvo.disabled || travado) return;
  if (alvo.dataset.candidato) {
    botaoSegurar?.cancelar();
    alternar(Number(alvo.dataset.candidato));
    return desenharEscolha();
  }
  ACOES[alvo.dataset.acao]?.();
});

document.addEventListener('contextmenu', (e) => e.preventDefault());

const retrato = matchMedia('(orientation: portrait)');
function orientar() {
  tela.inert = camada.inert = retrato.matches;
  const aparelho = Math.min(innerWidth, innerHeight) < 600 ? 'celular' : 'aparelho';
  document.querySelector('#girar-texto').textContent = `Gire seu ${aparelho} para continuar a votação`;
}
retrato.addEventListener('change', orientar);
orientar();

let pararEventos = null;
function iniciarEventos() {
  pararEventos?.();
  pararEventos = ouvir('/api/urna/eventos', carregar);
}

async function pulsar() {
  try {
    await chamar('ping', {});
    const voltou = !faixa.hidden;
    conexao(true);
    if (voltou) carregar();
  } catch (e) {
    if (e.rede) conexao(false);
    else carregar();
  }
}

setInterval(pulsar, 8000);
addEventListener('offline', () => conexao(false));
addEventListener('online', pulsar);

await carregar();
iniciarEventos();
if (!dados) {
  const tentar = setInterval(async () => {
    await carregar();
    if (dados) {
      clearInterval(tentar);
      iniciarEventos();
    }
  }, 3000);
}
