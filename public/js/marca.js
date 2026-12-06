import { api, logoDe } from './comum.js';

// Aplica a logo oficial enviada pelo administrador.
api('/api/publico/info').then((i) => {
  document.querySelectorAll('#girar-marca, [data-marca]').forEach((img) => (img.src = logoDe(i.logo_id)));
  if (i.demo) document.body.insertAdjacentHTML('beforeend', '<div class="demo">AMBIENTE DE DEMONSTRAÇÃO</div>');
}).catch(() => {});
