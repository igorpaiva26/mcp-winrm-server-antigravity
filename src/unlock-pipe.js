import net from 'net';
import os from 'os';

/**
 * Inicia um Named Pipe local (Windows) / Unix socket restrito ao usuário atual
 * para permitir desbloqueio externo do cofre sem digitar a senha mestra no chat.
 * Nenhuma senha ou chave é gravada em disco; tudo permanece apenas em RAM.
 */
export function startUnlockPipe(baseName, vault, auditLog) {
  const safeUser = (os.userInfo().username || 'user').replace(/[^a-zA-Z0-9_-]/g, '_');
  const pipePath =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\${baseName}-${safeUser}`
      : `/tmp/${baseName}-${safeUser}.sock`;

  const pipeServer = net.createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.setTimeout(10_000, () => socket.destroy());

    socket.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > 16_384) {
        socket.end(JSON.stringify({ success: false, error: 'Payload excede o limite.' }) + '\n');
        return;
      }
      const nlIdx = buffer.indexOf('\n');
      if (nlIdx === -1) return;

      const line = buffer.slice(0, nlIdx).trim();
      buffer = '';

      let reply;
      try {
        const req = JSON.parse(line);
        if (req.action === 'unlock') {
          if (!req.masterPassword || typeof req.masterPassword !== 'string') {
            throw new Error('Senha mestra não informada.');
          }
          const res = vault.unlock(req.masterPassword);
          const count = Array.isArray(res.servers) ? res.servers.length : 0;
          if (auditLog) auditLog('pipe_unlock', { success: true, count });
          reply = { success: true, serverCount: count, message: res.message };
        } else if (req.action === 'lock') {
          const res = vault.lock();
          if (auditLog) auditLog('pipe_lock', { success: true });
          reply = { success: true, message: res.message };
        } else if (req.action === 'status') {
          const st = vault.getStatus();
          reply = {
            success: true,
            isInitialized: st.isInitialized,
            isUnlocked: st.isUnlocked,
            serverCount: st.serverCount,
          };
        } else {
          throw new Error('Ação desconhecida no pipe.');
        }
      } catch (err) {
        if (auditLog) auditLog('pipe_error', { error: err.message });
        reply = { success: false, error: err.message };
      }

      socket.end(JSON.stringify(reply) + '\n');
    });

    socket.on('error', () => {});
  });

  pipeServer.on('error', (err) => {
    console.error(`[UnlockPipe:${baseName}] Aviso ao iniciar pipe (${pipePath}): ${err.message}`);
  });

  pipeServer.listen(pipePath, () => {
    console.error(`[UnlockPipe:${baseName}] Ouvindo em ${pipePath}`);
  });

  pipeServer.unref();
  return pipeServer;
}
