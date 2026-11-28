import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatGateway } from './chat.gateway';

/** Bağımlılıksız örnek: yalnızca userHasSocketAnywhere'in kullandığı alanlar */
function gatewayWith(remoteSockets: unknown[] | Error, localUsers: string[] = []) {
  const gw = Object.create(ChatGateway.prototype) as ChatGateway & Record<string, unknown>;
  gw.socketsByUser = new Map(localUsers.map((u) => [u, new Set(['s1'])]));
  gw.logger = { warn: () => undefined };
  gw.server = {
    in: () => ({
      fetchSockets: async () => {
        if (remoteSockets instanceof Error) throw remoteSockets;
        return remoteSockets;
      },
    }),
  };
  return (userId: string) =>
    (gw as unknown as { userHasSocketAnywhere: (id: string) => Promise<boolean> }).userHasSocketAnywhere(userId);
}

test('a socket on this instance counts', async () => {
  assert.equal(await gatewayWith([], ['u1'])('u1'), true);
});

test('a user who reconnected to another API instance is not treated as gone', async () => {
  assert.equal(await gatewayWith([{ id: 'remote' }])('u1'), true);
});

test('no socket anywhere means gone', async () => {
  assert.equal(await gatewayWith([])('u1'), false);
});

test('if other instances cannot be asked, keep the user (never kick by mistake)', async () => {
  assert.equal(await gatewayWith(new Error('timeout reached'))('u1'), true);
});
