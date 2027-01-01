import { useEffect } from 'react';
import { StatusBar, Text, View, useWindowDimensions } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { needsChannelPassword } from '@dracord/sdk';
import { colors } from '@dracord/app-theme';
import { useGuildChannel } from '../../../../lib/useGuildChannel';
import { ChannelPasswordView } from '../../../../components/ChannelPasswordView';
import { ActivityRoom } from '../../../../components/ActivityRoom';
import { GameWebEmbed } from '../../../../components/GameWebEmbed';
import { ShellHeader, useAppShell } from '../../../../components/shell/AppShell';

export default function ActivityScreen() {
  const { guildId = '', channelId = '' } = useLocalSearchParams<{
    guildId: string;
    channelId: string;
  }>();
  const { setActiveChannelId } = useAppShell();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const { channel, unlock } = useGuildChannel(guildId, channelId);
  /** a developer game in landscape gets the whole screen: no app header, no status bar */
  const immersive = channel?.gameKind === 'app' && width > height;

  useEffect(() => {
    setActiveChannelId(channelId);
  }, [channelId, setActiveChannelId]);

  if (!channel) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack.Screen options={{ headerShown: false }} />
        <ShellHeader title="Aktivite" showChannels showMembers />
        <Text style={{ color: colors.textMuted, padding: 16 }}>Aktivite yükleniyor…</Text>
      </View>
    );
  }

  if (needsChannelPassword(channel)) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack.Screen options={{ headerShown: false }} />
        <ShellHeader title={channel.name} showChannels showMembers />
        <ChannelPasswordView key={channel.id} name={channel.name} onUnlock={unlock} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar hidden={immersive} />
      {immersive ? null : <ShellHeader title={channel.name} showChannels showMembers />}
      {channel.gameKind === 'app' ? (
        // developer-portal game: the web embed joins the channel and opens the game frame
        <GameWebEmbed guildId={guildId} channelId={channel.id} onActivityLeave={() => router.back()} />
      ) : (
        <ActivityRoom guildId={guildId} channel={channel} />
      )}
    </View>
  );
}
