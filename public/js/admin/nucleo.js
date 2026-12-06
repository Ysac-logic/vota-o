import { api, html, icone, fmt, fotoDe, logoDe, pintar } from '../comum.js';
import { recortar } from './recorte.js';

export const estado = { eu: null, votacoes: [], votacaoId: localStorage.getItem('iml-votacao'), categoriaId: null, aba: 'sessoes', busca: '', arrastando: 0, adiado: false };

export const pode = (p) => estado.eu.permissoes.includes(p);
export const votacaoAtual = () => estado.votacoes.find((v) => v.id === estado.votacaoId) ?? null;
export const editavel = (v) => ['rascunho', 'aguardando'].includes(v?.status);
export const fechada = (v) => ['encerrada', 'arquivada'].includes(v?.status);

export function selecionar(id) {
  estado.votacaoId = id;
  estado.categoriaId = null;
  localStorage.setItem('iml-votacao', id);
}

export async function chamar(url, corpo, metodo = corpo === undefined ? 'GET' : 'POST') {
  try {
    return await api(`/api${url}`, { metodo, corpo, tempo: 30000, cabecalhos: estado.eu ? { 'x-csrf-token': estado.eu.csrf } : {} });
  } catch (e) {
    if (e.status === 401 && estado.eu) location.reload();
    throw e;
  }
}

export function aviso(mensagem, tipo = 'ok') {
  const el = document.createElement('div');
  el.className = `aviso aviso-${tipo}`;
  el.textContent = mensagem;
  (document.querySelector('dialog[open]:last-of-type') ?? document.querySelector('#avisos')).append(el);
  setTimeout(() => el.remove(), 4500);
}

export function dialogo(conteudo, { largo = false } = {}) {
  const d = document.createElement('dialog');
  d.className = `dialogo${largo ? ' largo' : ''}`;
  pintar(d, conteudo);
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target.closest('[data-fechar]')) d.close(); });
  d.showModal();
  return d;
}

const cabecalho = (titulo) => html`<header class="dialogo-topo"><h2>${titulo}</h2><button type="button" class="btn btn-fantasma btn-pequeno" data-fechar aria-label="Fechar">${icone('fechar')}</button></header>`;

export function confirmar({ titulo, corpo, botao = 'Confirmar', classe = 'btn-primario' }) {
  return new Promise((resolver) => {
    const d = dialogo(html`${cabecalho(titulo)}<div class="dialogo-corpo">${corpo}</div>
      <footer class="dialogo-rodape"><button class="btn" data-fechar>Cancelar</button><button class="btn ${classe}" data-sim>${botao}</button></footer>`);
    d.querySelector('[data-sim]').onclick = () => d.close('sim');
    d.addEventListener('close', () => resolver(d.returnValue === 'sim'));
  });
}

export function informar(titulo, corpo, opcoes) {
  return dialogo(html`${cabecalho(titulo)}<div class="dialogo-corpo">${corpo}</div>
    <footer class="dialogo-rodape"><button class="btn btn-primario" data-fechar>Fechar</button></footer>`, opcoes);
}

function campoHTML(c) {
  const ajuda = c.ajuda && html`<small>${c.ajuda}</small>`;
  const obrigatorio = c.obrigatorio && 'required';
  const marcado = (v) => v && 'checked';
  if (c.tipo === 'checkbox') return html`<label class="marcar total"><input type="checkbox" name="${c.nome}" ${marcado(c.valor)}> ${c.rotulo}</label>`;
  if (c.tipo === 'checks') {
    return html`<fieldset class="total"><legend>${c.rotulo}</legend>${c.opcoes.map((o) => html`<label class="marcar"><input type="checkbox" name="${c.nome}" value="${o}" checked> ${o}</label>`)}</fieldset>`;
  }
  if (c.tipo === 'imagem') {
    const padrao = c.logo ? logoDe(null) : fotoDe(null);
    return html`<div class="campo-imagem total" data-campo="${c.nome}">
      <img class="${c.logo ? 'previa-logo' : 'previa-foto'}" src="${c.valor ? `/img/${c.valor}` : padrao}" alt="Pré-visualização">
      <div><strong>${c.rotulo}</strong><small>JPG, PNG ou WebP, até 10 MB. Você poderá recortar e centralizar.</small>
        <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="${c.rotulo}">
        <button type="button" class="btn btn-pequeno" data-remover="${padrao}">Remover imagem</button>
        <input type="hidden" name="${c.nome}" value="${c.valor ?? ''}"></div></div>`;
  }
  let controle;
  if (c.tipo === 'select') {
    controle = html`<select name="${c.nome}" ${obrigatorio}>${c.opcoes.map(([v, r]) => html`<option value="${v}" ${String(v) === String(c.valor ?? '') && 'selected'}>${r}</option>`)}</select>`;
  } else if (c.tipo === 'textarea') {
    controle = html`<textarea name="${c.nome}" ${obrigatorio} placeholder="${c.exemplo ?? ''}">${c.valor}</textarea>`;
  } else {
    controle = html`<input name="${c.nome}" type="${c.tipo ?? 'text'}" value="${c.valor}" ${obrigatorio} min="${c.min ?? ''}" max="${c.max ?? ''}" autocomplete="${c.tipo === 'password' ? 'new-password' : 'off'}">`;
  }
  return html`<label class="campo ${c.tipo === 'textarea' || c.total ? 'total' : ''}">${c.rotulo}${c.obrigatorio && ' *'}${controle}${ajuda}</label>`;
}

export function formulario({ titulo, campos, botao = 'Salvar', classe = 'btn-primario', antes, aoEnviar, largo }) {
  const d = dialogo(html`${cabecalho(titulo)}<form novalidate>
    <div class="dialogo-corpo">${antes}<div class="campos">${campos.map(campoHTML)}</div><p class="erro" role="alert"></p></div>
    <footer class="dialogo-rodape"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn ${classe}">${botao}</button></footer>
  </form>`, { largo });
  const form = d.querySelector('form');
  const erro = form.querySelector('.erro');

  for (const bloco of form.querySelectorAll('.campo-imagem')) {
    const campo = campos.find((c) => c.nome === bloco.dataset.campo);
    const [arquivo, oculto, previa] = ['input[type=file]', 'input[type=hidden]', 'img'].map((s) => bloco.querySelector(s));
    arquivo.addEventListener('change', async () => {
      if (!arquivo.files[0]) return;
      try {
        const dataUrl = await recortar(arquivo.files[0], campo.logo
          ? { largura: 480, altura: 480, formato: 'image/png' } : { largura: 600, altura: 750, formato: 'image/jpeg' });
        if (dataUrl) {
          oculto.value = (await chamar('/admin/imagens', { dataUrl })).id;
          previa.src = dataUrl;
        }
        erro.textContent = '';
      } catch (e) {
        erro.textContent = e.message;
      }
      arquivo.value = '';
    });
    bloco.querySelector('[data-remover]').onclick = (e) => {
      oculto.value = '';
      previa.src = e.target.dataset.remover;
    };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const invalido = form.querySelector(':invalid:not(fieldset)');
    if (invalido) {
      erro.textContent = 'Preencha corretamente os campos obrigatórios.';
      return invalido.focus();
    }
    const valores = {};
    for (const c of campos) {
      if (c.tipo === 'checkbox') valores[c.nome] = form.elements[c.nome].checked;
      else if (c.tipo === 'checks') valores[c.nome] = [...form.querySelectorAll(`[name="${c.nome}"]:checked`)].map((i) => i.value);
      else valores[c.nome] = form.elements[c.nome].value;
    }
    const enviar = form.querySelector('footer .btn:last-child');
    enviar.disabled = true;
    try {
      await aoEnviar(valores);
      d.close();
    } catch (falha) {
      erro.textContent = falha.message;
      enviar.disabled = false;
    }
  });
  return d;
}

export const vazio = (titulo, texto, acao) => html`<div class="vazio cartao"><h3>${titulo}</h3><p>${texto}</p>${acao}</div>`;
export const botao = (acao, rotulo, { nome, id, classe = '', desligado, titulo } = {}) =>
  html`<button class="btn ${classe}" data-acao="${acao}" data-id="${id ?? ''}" ${desligado && 'disabled'} ${titulo && html`title="${titulo}" aria-label="${titulo}"`}>${nome && icone(nome)}${rotulo}</button>`;
export { fmt };
