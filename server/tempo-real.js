export function criarCanal() {
  const clientes = new Set();
  const pulso = setInterval(() => clientes.forEach((c) => c.res.write(': ok\n\n')), 15000);
  pulso.unref();

  return {
    conectar(req, res, grupo) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      const cliente = { res, grupo };
      clientes.add(cliente);
      req.on('close', () => clientes.delete(cliente));
    },
    // Os eventos nunca carregam dados: o cliente refaz a consulta com suas próprias permissões.
    emitir(tipo, grupos = ['admin', 'urna', 'telao']) {
      for (const c of clientes) if (grupos.includes(c.grupo)) c.res.write(`data: ${JSON.stringify({ tipo })}\n\n`);
    },
    encerrar() {
      clearInterval(pulso);
      clientes.forEach((c) => c.res.end());
      clientes.clear();
    }
  };
}
