import { api, html, icone, logoDe, fotoDe, ouvir, pintar } from './comum.js';
import { sons } from './som.js';
import { segurar } from './segurar.js';

const tela = document.querySelector('#tela');
const camada = document.querySelector('#camada');
const faixa = document.querySelector('#conexao');
const POR_PAGINA = 4;

let dados = null;
let modo = 'carregando';
let assinatura = '';
let escolha = null;
let outros = false;
let busca = '';
let pagina = 0;
let codigo = '';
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
    escolha = null;
    outros = false;
    busca = '';
    pagina = 0;
  }
  modo = s?.categoria ? 'voto' : 'inicio';
  desenhar();
}

async function carregar() {
  if (travado) return;
  try {
    const novo = await chamar('estado');
    conexao(true);
    if (!travado) aplicar(novo);
  } catch (e) {
    if (e.status === 401) {
      modo = 'parear';
      dados = null;
      desenhar();
    } else conexao(false);
  }
}

function desenhar(forcar = false) {
  const nova = JSON.stringify([modo, dados?.urna, dados?.votacao, dados?.logo_id, dados?.sessao?.id, dados?.sessao?.categoria?.id]);
  if (!forcar && nova === assinatura) return;
  assinatura = nova;
  botaoSegurar?.destruir();
  botaoSegurar = null;
  tela.className = `modo-${modo}`;
  ({ inicio: telaInicio, parear: telaCodigo, voto: telaVoto })[modo]?.();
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

function telaCodigo() {
  pintar(tela, html`
    <div class="codigo">
      <div class="codigo-texto">
        <img class="marca" src="${logoDe(dados?.logo_id)}" alt="">
        <h1>Parear esta urna</h1>
        <p>Informe o código gerado no painel administrativo, em Controle de sessões › Urnas.</p>
        <label class="sr-only" for="campo-codigo">Código de 6 números</label>
        <input id="campo-codigo" class="visor" inputmode="none" autocomplete="off" value="${codigo}" placeholder="••••••">
        <p class="erro" role="alert">${erro}</p>
      </div>
      <div class="teclado" aria-label="Teclado numérico">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => html`<button class="tecla" data-tecla="${n}">${n}</button>`)}
        <button class="tecla tecla-apagar" data-tecla="apagar">Apagar</button>
        <button class="tecla" data-tecla="0">0</button>
        <button class="tecla tecla-ok" data-acao="enviar" ${codigo.length === 6 ? '' : 'disabled'}>Parear</button>
      </div>
    </div>`);
  const campo = tela.querySelector('#campo-codigo');
  campo.addEventListener('input', () => definirCodigo(lerCodigo(campo.value)));
  if (matchMedia('(pointer: fine)').matches) campo.focus();
}

const lerCodigo = (texto) => texto.replace(/\D/g, '').slice(0, 6);

function definirCodigo(valor) {
  codigo = valor;
  erro = '';
  const campo = tela.querySelector('#campo-codigo');
  if (!campo) return;
  campo.value = codigo;
  tela.querySelector('.tecla-ok').disabled = codigo.length !== 6;
  tela.querySelector('.erro').textContent = '';
}

async function enviarCodigo() {
  if (codigo.length !== 6 || travado) return;
  travado = true;
  try {
    await chamar('parear', { codigo });
    codigo = '';
    travado = false;
    iniciarEventos();
    return carregar();
  } catch (e) {
    travado = false;
    erro = e.message;
    codigo = '';
    desenhar(true);
  }
}

function visiveis() {
  const todos = dados.sessao.categoria.candidatos;
  const marcados = todos.filter((c) => c.principal).slice(0, POR_PAGINA);
  const principais = marcados.length ? marcados : todos.slice(0, POR_PAGINA);
  return { todos, principais, demais: todos.filter((c) => !principais.includes(c)) };
}

const cartao = (c) => html`
  <button class="cartao-voto" data-candidato="${c.id}" aria-pressed="${escolha === c.id}">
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
        <p class="instrucao">Selecione o candidato de sua preferência.</p>
      </div>
      <div class="andamento">
        <p>Categoria ${c.indice + 1} de ${s.total} — ${feito.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% concluído</p>
        <div class="trilho" role="progressbar" aria-valuemin="0" aria-valuemax="${s.total}" aria-valuenow="${s.feitas}"><span style="width:${feito}%"></span></div>
        <p class="menor">${s.feitas} concluída(s) · faltam ${faltam}</p>
      </div>
    </header>
    <main id="area"></main>
    <footer class="voto-pe">
      <div id="lateral"></div>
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

function desenharArea() {
  const { principais, demais } = visiveis();
  const area = tela.querySelector('#area');
  pintar(tela.querySelector('#lateral'), demais.length > 0 && !outros
    ? html`<button class="btn btn-outros" data-acao="outros">${icone('pessoas')} OUTROS CANDIDATOS (${demais.length})</button>`
    : outros && html`<button class="btn btn-outros" data-acao="principais">${icone('esquerda')} Seleção principal</button>`);
  if (!outros) {
    area.className = '';
    pintar(area, html`<div class="grade">${principais.map(cartao)}</div>`);
    return;
  }
  area.className = 'area-outros';
  pintar(area, html`
    <div class="filtro">
      <strong>Outros candidatos</strong>
      <label class="busca">${icone('busca')}<span class="sr-only">Buscar por nome</span><input id="busca" type="search" placeholder="Buscar por nome" value="${busca}" autocomplete="off"></label>
      <div class="paginas">
        <button class="btn" data-acao="anterior" aria-label="Página anterior">${icone('esquerda')}</button>
        <span id="numero-pagina" aria-live="polite"></span>
        <button class="btn" data-acao="proxima" aria-label="Próxima página">${icone('direita')}</button>
      </div>
    </div>
    <div class="grade" id="grade-outros"></div>`);
  area.querySelector('#busca').addEventListener('input', (e) => {
    busca = e.target.value;
    pagina = 0;
    desenharOutros();
  });
  desenharOutros();
}

const semAcento = (t) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function desenharOutros() {
  const lista = visiveis().demais.filter((c) => semAcento(`${c.nome} ${c.nome_exibicao}`).includes(semAcento(busca.trim())));
  const total = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  pagina = Math.min(Math.max(0, pagina), total - 1);
  pintar(tela.querySelector('#grade-outros'), lista.length
    ? lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA).map(cartao)
    : html`<p class="nenhum">Nenhum candidato encontrado.</p>`);
  tela.querySelector('#numero-pagina').textContent = `${pagina + 1} de ${total}`;
  tela.querySelector('[data-acao=anterior]').disabled = pagina === 0;
  tela.querySelector('[data-acao=proxima]').disabled = pagina >= total - 1;
}

function desenharEscolha() {
  const c = visiveis().todos.find((x) => x.id === escolha);
  pintar(tela.querySelector('#escolhido'), c
    ? html`<img src="${fotoDe(c.foto_id)}" alt=""><div><span>Selecionado</span><strong>${c.nome_exibicao}</strong></div>`
    : html`<div><strong class="pendente">Toque em um candidato</strong></div>`);
  tela.querySelectorAll('[data-candidato]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.candidato) === escolha));
  tela.querySelector('#confirmar').disabled = !c;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function confirmarVoto() {
  if (travado || !escolha) return;
  travado = true;
  const envio = { sessao: dados.sessao.id, categoria: dados.sessao.categoria.id, candidato: escolha };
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
  escolha = null;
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
  enviar: enviarCodigo,
  telacheia: telaCheia,
  outros() { botaoSegurar?.cancelar(); outros = true; pagina = 0; busca = ''; desenharArea(); desenharEscolha(); },
  principais() { botaoSegurar?.cancelar(); outros = false; desenharArea(); desenharEscolha(); },
  anterior() { pagina--; desenharOutros(); },
  proxima() { pagina++; desenharOutros(); }
};

tela.addEventListener('click', (e) => {
  const alvo = e.target.closest('button');
  if (!alvo || alvo.disabled || travado) return;
  if (alvo.dataset.tecla) {
    return definirCodigo(alvo.dataset.tecla === 'apagar' ? codigo.slice(0, -1) : (codigo + alvo.dataset.tecla).slice(0, 6));
  }
  if (alvo.dataset.candidato) {
    botaoSegurar?.cancelar();
    escolha = Number(alvo.dataset.candidato);
    return desenharEscolha();
  }
  ACOES[alvo.dataset.acao]?.();
});

document.addEventListener('keydown', (e) => {
  if (modo !== 'parear' || travado) return;
  if (e.key === 'Enter') return enviarCodigo();
  if (e.target.id === 'campo-codigo') return;
  if (/^\d$/.test(e.key)) definirCodigo((codigo + e.key).slice(0, 6));
  if (e.key === 'Backspace') definirCodigo(codigo.slice(0, -1));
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
  if (modo === 'parear') return;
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
if (modo !== 'parear') iniciarEventos();
if (!dados && modo !== 'parear') {
  const tentar = setInterval(async () => {
    await carregar();
    if (dados || modo === 'parear') {
      clearInterval(tentar);
      if (dados) iniciarEventos();
    }
  }, 3000);
}
