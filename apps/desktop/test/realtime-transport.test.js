import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { Server } from 'socket.io';
import { io } from 'socket.io-client';
import { REALTIME_CONFIG_PATH, desktopSocketOptions, subscribeDesktopLaboratory } from '../src/main/realtimeTransport';

test('Electron main usa Node sin Origin opaco, token vigente y scope de su lab', { timeout: 5000 }, async () => {
  assert.equal(REALTIME_CONFIG_PATH, '/realtime/config');
  let token = 'S1';
  const http = createServer();
  const server = new Server(http, { cors: { origin: ['http://web.example.test'], credentials: true } });
  const observed = [];
  server.on('connection', socket => {
    observed.push({ origin: socket.handshake.headers.origin, token: socket.handshake.auth.token });
    socket.on('scope.subscribe', (payload, ack) => {
      assert.equal(payload.scopeType, 'lab');
      assert.equal(payload.resourceId, '4');
      ack({ accepted: true, canonicalScope: 'tenant:T:lab:4' });
    });
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  const options = desktopSocketOptions(() => token);
  assert.equal(options.reconnection, true);
  const client = io(`http://127.0.0.1:${http.address().port}`, options);
  try {
    await once(client, 'connect');
    await subscribeDesktopLaboratory(client, 4);
    assert.deepEqual(observed, [{ origin: undefined, token: 'S1' }]);
    token = 'S2';
    const reconnected = once(client, 'connect');
    // Corte de red: el transporte debe reconectar solo, sin foco ni timer de 60 s.
    [...server.sockets.sockets.values()][0].conn.close();
    await reconnected;
    assert.equal(observed[1].token, 'S2');
  } finally {
    client.disconnect();
    await new Promise(resolve => server.close(resolve));
  }
});
