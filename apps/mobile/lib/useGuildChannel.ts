import { useCallback, useEffect, useState } from 'react';
import type { ChannelSummary } from '@dracord/types';
import { useAuth } from './auth';

/** Ekranın kanalı; şifresi değişince yeniden okunur */
export function useGuildChannel(guildId: string, channelId: string) {
  const { client } = useAuth();
  const [channel, setChannel] = useState<ChannelSummary | null>(null);

  const reload = useCallback(
    () =>
      client
        .getGuildChannels(guildId)
        .then((list) => setChannel(list.find((c) => c.id === channelId) ?? null))
        .catch(() => undefined),
    [client, guildId, channelId],
  );

  useEffect(() => {
    void reload();
    return client.onChannelAccess((p) => {
      if (p.channelId === channelId) void reload();
    });
  }, [client, channelId, reload]);

  const unlock = useCallback(
    async (password: string) => {
      const opened = await client.unlockChannel(channelId, password);
      setChannel((prev) => (prev ? { ...prev, ...opened } : opened));
    },
    [client, channelId],
  );

  return { channel, unlock };
}
