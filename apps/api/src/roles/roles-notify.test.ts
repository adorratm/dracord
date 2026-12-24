import 'reflect-metadata';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SocketEvents } from '@dracord/types';
import { RolesService } from './roles.service';

type Sent = { to: string; event: string; payload: unknown };

function setup(found: unknown = { id: 'x', name: 'Mod' }) {
  const sent: Sent[] = [];
  const em = {
    findOne: async () => found,
    save: async () => undefined,
    create: (_: unknown, v: unknown) => v,
    delete: async () => undefined,
    remove: async () => undefined,
  };
  const broadcast = {
    emitToGuild: (g: string, event: string, payload: unknown) => sent.push({ to: `guild:${g}`, event, payload }),
    emitToUsers: (u: string[], event: string, payload: unknown) => sent.push({ to: `user:${u.join()}`, event, payload }),
  };
  const service = new RolesService(
    em as never,
    { requirePermission: async () => undefined } as never,
    { assertNotPlatformAdminTarget: async () => undefined } as never,
    broadcast as never,
  );
  return { service, sent };
}

describe('role changes reach open clients', () => {
  it('tells the guild and the member when a role is taken away', async () => {
    const { service, sent } = setup();
    await service.removeMemberRole('g', 'member', 'admin', 'r');
    const payload = { guildId: 'g', userId: 'member' };
    assert.deepEqual(sent, [
      { to: 'guild:g', event: SocketEvents.GUILD_ROLES_UPDATE, payload },
      { to: 'user:member', event: SocketEvents.GUILD_ROLES_UPDATE, payload },
    ]);
  });

  it('tells the whole guild when the role itself goes', async () => {
    const { service, sent } = setup();
    await service.deleteRole('g', 'r', 'admin');
    assert.deepEqual(sent, [
      { to: 'guild:g', event: SocketEvents.GUILD_ROLES_UPDATE, payload: { guildId: 'g', userId: null } },
    ]);
  });

  it('stays silent when nothing changed', async () => {
    const { service, sent } = setup(null);
    await assert.rejects(service.addMemberRole('g', 'member', 'admin', 'r'));
    assert.deepEqual(sent, []);
  });
});
