import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { needsChannelPassword } from '@dracord/sdk';
import { colors } from '@dracord/app-theme';
import { useGuildChannel } from '../../../../lib/useGuildChannel';
import { ChannelPasswordView } from '../../../../components/ChannelPasswordView';
import { VoiceRoom } from '../../../../components/VoiceRoom';
import { ShellHeader, useAppShell } from '../../../../components/shell/AppShell';

export default function VoiceScreen() {
  const { guildId = '', channelId = '' } = useLocalSearchParams<{
    guildId: string;
    channelId: string;
  }>();
  const { setActiveChannelId } = useAppShell();
  const { channel, unlock } = useGuildChannel(guildId, channelId);

  useEffect(() => {
    setActiveChannelId(channelId);
  }, [channelId, setActiveChannelId]);

  if (!channel) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Stack.Screen options={{ headerShown: false }} />
        <ShellHeader title="Ses" showChannels showMembers />
        <Text style={{ color: colors.textMuted, padding: 16 }}>Ses odası yükleniyor…</Text>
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
      <ShellHeader title={channel.name} showChannels showMembers />
      <VoiceRoom channel={channel} guildId={guildId} />
    </View>
  );
}
