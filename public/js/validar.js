import { api, fmt, html, pintar, selo } from './comum.js';

const form = document.querySelector('form');
const saida = document.querySelector('#saida');

async function consultar(codigo) {
  try {
    const r = await api(`/api/publico/validar/${encodeURIComponent(codigo)}`);
    pintar(saida, html`<div class="cartao">
      ${selo(r.integro ? ['Documento autêntico e íntegro', 'verde'] : ['Falha de integridade', 'vermelho'])}
      <dl>${[['Relatório', r.relatorio], ['Votação', r.votacao], ['Igreja', r.igreja], ['Data', fmt.data(r.data)], ['Encerramento', fmt.dataHora(r.encerrada_em)],
        ['Emissão', fmt.dataHora(r.emitido_em)], ['Participantes', r.participantes], ['Votos', r.votos], ['SHA-256', r.hash]]
        .map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></div>`);
  } catch (e) {
    pintar(saida, html`<p class="erro">${e.message}</p>`);
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  consultar(form.elements.codigo.value.trim());
});

const inicial = new URLSearchParams(location.search).get('codigo');
if (inicial) {
  form.elements.codigo.value = inicial;
  consultar(inicial);
}
