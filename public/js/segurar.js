// Confirmação por pressionamento contínuo: Pointer Events (mouse, toque, caneta) e teclado.
export function segurar(botao, { duracao = 2000, aoConfirmar }) {
  const controle = new AbortController();
  const opcoes = { signal: controle.signal };
  let inicio = 0;
  let quadro = 0;
  let ativo = false;
  let ponteiro = null;
  let tecla = null;

  const progresso = (p) => {
    botao.style.setProperty('--p', p);
    botao.dataset.progresso = Math.round(p * 100);
  };
  function cancelar() {
    if (!ativo) return;
    ativo = false;
    ponteiro = tecla = null;
    cancelAnimationFrame(quadro);
    botao.classList.remove('segurando');
    progresso(0);
  }
  function passo() {
    if (!ativo) return;
    const p = Math.min(1, (performance.now() - inicio) / duracao);
    progresso(p);
    if (p < 1) {
      quadro = requestAnimationFrame(passo);
      return;
    }
    ativo = false;
    botao.classList.remove('segurando');
    botao.disabled = true;
    aoConfirmar();
  }
  function comecar() {
    if (ativo || botao.disabled) return false;
    ativo = true;
    inicio = performance.now();
    botao.classList.add('segurando');
    quadro = requestAnimationFrame(passo);
    return true;
  }

  botao.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button > 0) return;
    e.preventDefault();
    if (comecar()) {
      ponteiro = e.pointerId;
      try { botao.setPointerCapture(e.pointerId); } catch { /* ponteiro já liberado */ }
    }
  }, opcoes);
  botao.addEventListener('pointermove', (e) => {
    if (!ativo || e.pointerId !== ponteiro) return;
    const r = botao.getBoundingClientRect();
    const folga = 24;
    if (e.clientX < r.left - folga || e.clientX > r.right + folga || e.clientY < r.top - folga || e.clientY > r.bottom + folga) cancelar();
  }, opcoes);
  for (const tipo of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    botao.addEventListener(tipo, (e) => { if (e.pointerId === ponteiro) cancelar(); }, opcoes);
  }
  botao.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat && comecar()) tecla = e.key;
  }, opcoes);
  botao.addEventListener('keyup', (e) => {
    if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
    if (e.key === tecla) cancelar();
  }, opcoes);
  botao.addEventListener('blur', cancelar, opcoes);
  botao.addEventListener('click', (e) => e.preventDefault(), opcoes);
  window.addEventListener('blur', cancelar, opcoes);
  document.addEventListener('visibilitychange', cancelar, opcoes);
  matchMedia('(orientation: portrait)').addEventListener('change', cancelar, opcoes);

  return { cancelar, destruir() { cancelar(); controle.abort(); } };
}
