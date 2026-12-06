const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

class Marcado {
  constructor(t) { this.t = t; }
  toString() { return this.t; }
}

const renderizar = (v) => {
  if (v instanceof Marcado) return v.t;
  if (Array.isArray(v)) return v.map(renderizar).join('');
  if (v === false || v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]);
};

// Todo valor interpolado é escapado (proteção contra XSS).
export const html = (partes, ...valores) => new Marcado(partes.reduce((s, p, i) => s + renderizar(valores[i - 1]) + p));

export function pintar(el, conteudo) {
  el.innerHTML = renderizar(conteudo);
  return el;
}

export async function api(url, { metodo = 'GET', corpo, cabecalhos = {}, tempo = 12000 } = {}) {
  let res;
  try {
    res = await fetch(url, {
      method: metodo,
      headers: { ...(corpo && { 'content-type': 'application/json' }), ...cabecalhos },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(tempo)
    });
  } catch {
    throw Object.assign(new Error('Sem conexão com o servidor.'), { rede: true });
  }
  const dados = await res.json().catch(() => null);
  if (!res.ok || dados === null) {
    throw Object.assign(new Error(dados?.erro ?? 'Falha na solicitação.'), { status: res.status, rede: res.status >= 500 || res.ok });
  }
  return dados;
}

export function ouvir(url, aoEvento, aoStatus = () => {}) {
  let fonte;
  let espera;
  let ativo = true;
  const abrir = () => {
    if (!ativo) return;
    fonte = new EventSource(url);
    fonte.onopen = () => { aoStatus(true); aoEvento(); };
    fonte.onmessage = () => { clearTimeout(espera); espera = setTimeout(aoEvento, 80); };
    fonte.onerror = () => {
      aoStatus(false);
      if (fonte.readyState === EventSource.CLOSED) setTimeout(abrir, 4000);
    };
  };
  abrir();
  return () => { ativo = false; fonte?.close(); };
}

const ICONES = {
  painel: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  voto: '<path d="M4 11v9h16v-9"/><path d="M2 11h20"/><path d="M8 11V4h8v7"/><path d="m10 7 1.5 1.5L14 6"/>',
  lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pessoas: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>',
  monitor: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  grafico: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-9"/>',
  arquivo: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  ajustes: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  escudo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  esquerda: '<path d="m15 18-6-6 6-6"/>',
  direita: '<path d="m9 18 6-6-6-6"/>',
  cima: '<path d="m18 15-6-6-6 6"/>',
  baixo: '<path d="m6 9 6 6 6-6"/>',
  tocar: '<path d="M7 4l13 8-13 8z"/>',
  pausar: '<path d="M8 4v16M16 4v16"/>',
  repetir: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  tela: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  som: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  mudo: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
  trofeu: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h4v2a4 4 0 0 1-4 4M7 5H3v2a4 4 0 0 0 4 4"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  editar: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  lixeira: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  fechar: '<path d="M18 6 6 18M6 6l12 12"/>',
  sair: '<path d="M9 21H5V3h4M16 17l5-5-5-5M21 12H9"/>',
  semrede: '<path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-3M19 13a10 10 0 0 0-3-2M2 9a15 15 0 0 1 4-3M22 9A15 15 0 0 0 11 5M12 20h.01"/>',
  imprimir: '<path d="M6 9V3h12v6M6 18H3v-7h18v7h-3"/><path d="M6 14h12v7H6z"/>',
  baixar: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  olho: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12"/><circle cx="12" cy="12" r="3"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13" r="4"/>',
  busca: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'
};

export const icone = (nome) => new Marcado(`<svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome] ?? ''}</svg>`);

export const fmt = {
  data: (iso) => (iso ? iso.split('-').reverse().join('/') : '—'),
  dataHora: (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }) : '—'),
  hora: (ms) => (ms ? new Date(ms).toLocaleTimeString('pt-BR') : '—'),
  duracao(ms) {
    if (ms === null || ms === undefined) return '—';
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h) return `${h}h ${String(m).padStart(2, '0')}min`;
    return m ? `${m}min ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
  },
  pct: (n) => `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`
};

export const fotoDe = (id) => (id ? `/img/${id}` : '/imagens/candidato.svg');
export const logoDe = (id) => (id ? `/img/${id}` : '/imagens/marca.svg');

export const STATUS = {
  rascunho: ['Rascunho', 'cinza'], aguardando: ['Aguardando início', 'azul'], andamento: ['Em andamento', 'verde'],
  pausada: ['Pausada', 'ambar'], encerrada: ['Encerrada', 'escuro'], arquivada: ['Arquivada', 'cinza']
};
export const SESSAO = {
  autorizada: ['Autorizada', 'azul'], andamento: ['Em andamento', 'verde'], concluida: ['Concluída', 'escuro'],
  interrompida: ['Interrompida', 'ambar'], cancelada: ['Cancelada', 'vermelho']
};
export const selo = ([rotulo, cor]) => html`<span class="selo selo-${cor}">${rotulo}</span>`;
