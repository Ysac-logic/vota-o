import { html, pintar } from '../comum.js';

// Recorte, centralização, enquadramento e compressão de imagens no próprio navegador.
export async function recortar(arquivo, { largura, altura, formato }) {
  if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) throw new Error('Formato não aceito. Use JPG, PNG ou WebP.');
  if (arquivo.size > 10 * 1024 * 1024) throw new Error('O arquivo deve ter no máximo 10 MB.');
  const img = await createImageBitmap(arquivo).catch(() => { throw new Error('Não foi possível ler a imagem.'); });

  return new Promise((resolver) => {
    const d = document.createElement('dialog');
    d.className = 'dialogo recortador';
    pintar(d, html`<header class="dialogo-topo"><h2>Ajustar imagem</h2></header>
      <div class="dialogo-corpo">
        <canvas width="${largura}" height="${altura}" tabindex="0" aria-label="Área de recorte. Arraste ou use as setas para mover."></canvas>
        <label class="campo">Zoom<input type="range" step="0.01" max="4"></label>
        <div class="grupo"><button type="button" class="btn btn-pequeno" data-r="centro">Centralizar</button><button type="button" class="btn btn-pequeno" data-r="inteira">Mostrar imagem inteira</button></div>
      </div>
      <footer class="dialogo-rodape"><button type="button" class="btn" data-r="cancelar">Cancelar</button><button type="button" class="btn btn-primario" data-r="usar">Usar imagem</button></footer>`);
    document.body.append(d);

    const tela = d.querySelector('canvas');
    const g = tela.getContext('2d');
    const zoom = d.querySelector('input[type=range]');
    const cobrir = Math.max(largura / img.width, altura / img.height);
    const conter = Math.min(largura / img.width, altura / img.height);
    zoom.min = conter / cobrir;
    zoom.value = 1;
    let x = 0;
    let y = 0;
    let saida = null;

    function desenhar() {
      const escala = cobrir * zoom.value;
      const w = img.width * escala;
      const h = img.height * escala;
      const mx = Math.abs(w - largura) / 2;
      const my = Math.abs(h - altura) / 2;
      x = Math.max(-mx, Math.min(mx, x));
      y = Math.max(-my, Math.min(my, y));
      g.clearRect(0, 0, largura, altura);
      if (formato === 'image/jpeg') {
        g.fillStyle = '#fff';
        g.fillRect(0, 0, largura, altura);
      }
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (largura - w) / 2 + x, (altura - h) / 2 + y, w, h);
    }

    function comprimir() {
      let origem = tela;
      for (const [qualidade, reducao] of [[0.86, 1], [0.76, 1], [0.64, 1], [0.7, 0.75], [0.65, 0.55], [0.6, 0.4]]) {
        if (reducao < 1) {
          origem = document.createElement('canvas');
          origem.width = largura * reducao;
          origem.height = altura * reducao;
          origem.getContext('2d').drawImage(tela, 0, 0, origem.width, origem.height);
        }
        const url = origem.toDataURL(formato, qualidade);
        if (url.length * 0.75 < 600 * 1024) return url;
      }
      return origem.toDataURL('image/jpeg', 0.5);
    }

    let arrasto = null;
    tela.addEventListener('pointerdown', (e) => {
      arrasto = [e.clientX, e.clientY];
      tela.setPointerCapture(e.pointerId);
    });
    tela.addEventListener('pointermove', (e) => {
      if (!arrasto) return;
      const f = largura / tela.clientWidth;
      x += (e.clientX - arrasto[0]) * f;
      y += (e.clientY - arrasto[1]) * f;
      arrasto = [e.clientX, e.clientY];
      desenhar();
    });
    for (const t of ['pointerup', 'pointercancel']) tela.addEventListener(t, () => (arrasto = null));
    tela.addEventListener('keydown', (e) => {
      const m = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
      if (!m) return;
      e.preventDefault();
      x += m[0];
      y += m[1];
      desenhar();
    });
    zoom.addEventListener('input', desenhar);
    d.addEventListener('click', (e) => {
      const acao = e.target.dataset?.r;
      if (!acao) return;
      if (acao === 'centro') { x = y = 0; desenhar(); }
      if (acao === 'inteira') { zoom.value = zoom.min; x = y = 0; desenhar(); }
      if (acao === 'usar') { saida = comprimir(); d.close(); }
      if (acao === 'cancelar') d.close();
    });
    d.addEventListener('close', () => { d.remove(); resolver(saida); });
    desenhar();
    d.showModal();
  });
}
