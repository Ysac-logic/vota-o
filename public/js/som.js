let audio = null;

function contexto() {
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  return audio;
}

function nota(frequencia, inicio, duracao, tipo = 'square', volume = 0.09) {
  const c = contexto();
  const t = c.currentTime + inicio;
  const osc = c.createOscillator();
  const ganho = c.createGain();
  osc.type = tipo;
  osc.frequency.value = frequencia;
  ganho.gain.setValueAtTime(0.0001, t);
  ganho.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  ganho.gain.setValueAtTime(volume, t + duracao * 0.75);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
  osc.connect(ganho).connect(c.destination);
  osc.start(t);
  osc.stop(t + duracao + 0.02);
}

export const sons = {
  liberar() { try { contexto(); } catch { /* sem áudio */ } },
  bloqueado: () => !audio || audio.state !== 'running',
  confirmar() {
    [0, 0.085, 0.17].forEach((t) => nota(1568, t, 0.06));
    nota(1175, 0.27, 0.09);
    nota(1568, 0.37, 0.42);
  },
  // "Pirililili" de fim de votação, no estilo da urna eletrônica.
  finalizar() {
    for (let i = 0; i < 6; i++) {
      nota(2160, i * 0.11, 0.055, 'square', 0.14);
      nota(1720, i * 0.11 + 0.055, 0.055, 'square', 0.14);
    }
    nota(2160, 0.68, 1, 'square', 0.14);
  },
  revelar: () => nota(660, 0, 0.12, 'sine', 0.08),
  celebrar() {
    [392, 523, 659].forEach((f, i) => nota(f, i * 0.11, 0.18, 'triangle', 0.12));
    [523, 659, 784, 1047].forEach((f) => nota(f, 0.36, 1.1, 'sine', 0.06));
  }
};
