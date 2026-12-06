const reduzido = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function ajustar(tela) {
  tela.width = tela.clientWidth;
  tela.height = tela.clientHeight;
  return tela.getContext('2d');
}

export function particulas(tela) {
  if (reduzido()) return () => {};
  const g = ajustar(tela);
  const pontos = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random(), r: 1 + Math.random() * 2.5, v: 0.0004 + Math.random() * 0.0009 }));
  let quadro;
  const desenhar = () => {
    g.clearRect(0, 0, tela.width, tela.height);
    const escala = tela.height / 800;
    for (const p of pontos) {
      p.y = (p.y - p.v + 1) % 1;
      g.fillStyle = 'rgba(190,212,255,0.45)';
      g.beginPath();
      g.arc(p.x * tela.width, p.y * tela.height, p.r * escala, 0, Math.PI * 2);
      g.fill();
    }
    quadro = requestAnimationFrame(desenhar);
  };
  desenhar();
  return () => cancelAnimationFrame(quadro);
}

let quadroConfete = 0;
export const confetes = {
  parar() {
    cancelAnimationFrame(quadroConfete);
    const tela = document.querySelector('#confetes');
    tela?.getContext('2d').clearRect(0, 0, tela.width, tela.height);
  },
  soltar() {
    const tela = document.querySelector('#confetes');
    if (!tela || reduzido()) return;
    this.parar();
    const g = ajustar(tela);
    const cores = ['#ffffff', '#6f9cf0', '#1c55c0', '#e0a92b', '#f4d27a'];
    const u = tela.height / 100;
    const papeis = Array.from({ length: 170 }, (_, i) => ({
      x: Math.random() * tela.width, y: -Math.random() * tela.height * 0.7, w: (0.5 + Math.random()) * u, h: (0.4 + Math.random() * 0.5) * u,
      vy: (0.28 + Math.random() * 0.35) * u, vx: (Math.random() - 0.5) * 0.2 * u, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.2, cor: cores[i % cores.length]
    }));
    const inicio = performance.now();
    const desenhar = (agora) => {
      g.clearRect(0, 0, tela.width, tela.height);
      if (agora - inicio > 6000) return;
      g.globalAlpha = Math.min(1, (6000 - (agora - inicio)) / 1200);
      for (const p of papeis) {
        p.x += p.vx + Math.sin(p.a) * 0.08 * u;
        p.y += p.vy;
        p.a += p.va;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.a);
        g.fillStyle = p.cor;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.a)));
        g.restore();
      }
      quadroConfete = requestAnimationFrame(desenhar);
    };
    quadroConfete = requestAnimationFrame(desenhar);
  }
};
