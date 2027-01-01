import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { DracordClient } from '@dracord/sdk';
import type { ChannelFollowDto, ChannelSummary } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { inputStyle } from '../../lib/ui';
import { ChoiceRow, Msg, SectionTitle, ToggleRow, errText, type FormMsg } from '../form';

export const SLOW_MODE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Kapalı' },
  { value: 5, label: '5 sn' },
  { value: 10, label: '10 sn' },
  { value: 30, label: '30 sn' },
  { value: 60, label: '1 dk' },
  { value: 300, label: '5 dk' },
  { value: 900, label: '15 dk' },
  { value: 3600, label: '1 saat' },
  { value: 21600, label: '6 saat' },
];

export const slowModeLabel = (sec: number | undefined | null): string | null =>
  sec && sec > 0 ? (SLOW_MODE_OPTIONS.find((o) => o.value === sec)?.label ?? `${sec} sn`) : null;

/** Kanal şifresi (her tür) + B8 — metin kanalı: yavaş mod, duyuru kanalı, takip edenler (web `ChannelExtrasSettings`) */
export function ChannelExtrasSheet({
  client,
  channel,
  onClose,
  onUpdated,
}: {
  client: DracordClient;
  channel: ChannelSummary | null;
  onClose: () => void;
  onUpdated?: (c: ChannelSummary) => void;
}) {
  const [password, setPassword] = useState('');
  const [slow, setSlow] = useState(0);
  const [ann, setAnn] = useState(false);
  const [followers, setFollowers] = useState<ChannelFollowDto[]>([]);
  const [following, setFollowing] = useState<ChannelFollowDto[]>([]);
  const [msg, setMsg] = useState<FormMsg>(null);

  useEffect(() => {
    if (!channel) return;
    setSlow(channel.slowModeSec ?? 0);
    setAnn(Boolean(channel.isAnnouncement));
    if (channel.type !== 'TEXT') return;
    void client.listChannelFollowers(channel.id).then(setFollowers).catch(() => setFollowers([]));
    void client.listChannelFollowing(channel.id).then(setFollowing).catch(() => setFollowing([]));
  }, [client, channel]);

  useEffect(() => {
    setMsg(null);
    setPassword('');
  }, [channel?.id]);

  const save = async (patch: { slowModeSec?: number; isAnnouncement?: boolean; password?: string | null }) => {
    if (!channel) return;
    setMsg(null);
    try {
      const c = await client.updateChannel(channel.id, patch);
      onUpdated?.(c);
      if ('password' in patch) setPassword('');
      setMsg({ ok: true, text: 'Kaydedildi' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    }
  };

  return (
    <Modal visible={Boolean(channel)} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '85%' }}
        >
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17, flex: 1 }} numberOfLines={1}>
                #{channel?.name}
              </Text>
              <Pressable onPress={onClose} hitSlop={8}>
                <Text style={{ color: colors.textMuted }}>Kapat</Text>
              </Pressable>
            </View>
            <SectionTitle
              hint={
                channel?.hasPassword
                  ? 'Şifre açık. Yeni şifre koyarsan herkese bir kez yeniden sorulur.'
                  : 'Şifre koyarsan ilk kez girenlere sorulur; bir kez giren bir daha girmez.'
              }
            >
              Kanal şifresi
            </SectionTitle>
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder={channel?.hasPassword ? 'Yeni şifre' : 'Şifre'}
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={64}
              accessibilityLabel="Kanal şifresi"
              style={inputStyle}
            />
            <View style={{ flexDirection: 'row', gap: 20, marginTop: 10 }}>
              <Pressable
                disabled={!password.trim()}
                onPress={() => void save({ password: password.trim() })}
                hitSlop={6}
              >
                <Text style={{ color: colors.primary, fontWeight: '700', opacity: password.trim() ? 1 : 0.5 }}>
                  {channel?.hasPassword ? 'Şifreyi değiştir' : 'Şifre koy'}
                </Text>
              </Pressable>
              {channel?.hasPassword ? (
                <Pressable onPress={() => void save({ password: null })} hitSlop={6}>
                  <Text style={{ color: colors.danger, fontWeight: '700' }}>Şifreyi kaldır</Text>
                </Pressable>
              ) : null}
            </View>
            {channel?.type === 'TEXT' ? (
              <>
            <SectionTitle hint="Bir üye bu kanala bu sıklıktan fazla yazamaz. Moderatörler muaf.">Yavaş mod</SectionTitle>
            <ChoiceRow
              options={SLOW_MODE_OPTIONS}
              value={slow}
              onChange={(v) => {
                setSlow(v);
                void save({ slowModeSec: v });
              }}
            />
            <View style={{ height: 8 }} />
            <ToggleRow
              label="Duyuru kanalı"
              desc="Başka sunucular bu kanalı takip edebilir; buraya yazılan her mesaj onların kanalına da düşer."
              value={ann}
              onChange={(v) => {
                setAnn(v);
                void save({ isAnnouncement: v });
              }}
            />
            {followers.length ? (
              <>
                <SectionTitle>{`Takip eden kanallar (${followers.length})`}</SectionTitle>
                {followers.map((f) => (
                  <Row
                    key={f.id}
                    text={`${f.targetGuildName} › #${f.targetChannelName}`}
                    action="Kaldır"
                    onPress={() => void client.unfollowChannel(f.id).then(() => setFollowers((x) => x.filter((y) => y.id !== f.id)))}
                  />
                ))}
              </>
            ) : null}
            {following.length ? (
              <>
                <SectionTitle>Bu kanalın takip ettikleri</SectionTitle>
                {following.map((f) => (
                  <Row
                    key={f.id}
                    text={`${f.sourceGuildName} › #${f.sourceChannelName}`}
                    action="Takibi bırak"
                    onPress={() => void client.unfollowChannel(f.id).then(() => setFollowing((x) => x.filter((y) => y.id !== f.id)))}
                  />
                ))}
              </>
            ) : null}
              </>
            ) : null}
            <Msg msg={msg} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Row({ text, action, onPress }: { text: string; action: string; onPress: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 8 }}>
      <Text style={{ color: colors.text, flex: 1 }} numberOfLines={1}>
        {text}
      </Text>
      <Pressable onPress={onPress} hitSlop={6}>
        <Text style={{ color: colors.danger, fontWeight: '600' }}>{action}</Text>
      </Pressable>
    </View>
  );
}

/** B8 — duyuru kanalı başlığında: duyuruları kendi sunucundaki bir kanala al */
export function AnnouncementFollowSheet({
  client,
  channel,
  guilds,
  open,
  onClose,
}: {
  client: DracordClient;
  channel: ChannelSummary;
  guilds: Array<{ id: string; name: string }>;
  open: boolean;
  onClose: () => void;
}) {
  const [guildId, setGuildId] = useState<string | null>(null);
  const [targets, setTargets] = useState<ChannelSummary[]>([]);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [msg, setMsg] = useState<FormMsg>(null);

  useEffect(() => {
    setTargetId(null);
    if (!guildId) {
      setTargets([]);
      return;
    }
    void client
      .getGuildChannels(guildId)
      .then((l) => setTargets(l.filter((c) => c.type === 'TEXT' && c.id !== channel.id)))
      .catch(() => setTargets([]));
  }, [client, guildId, channel.id]);

  const follow = async () => {
    if (!targetId) return;
    setMsg(null);
    try {
      const f = await client.followChannel(channel.id, targetId);
      setMsg({ ok: true, text: `Takip ediliyor: ${f.targetGuildName} › #${f.targetChannelName}` });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Takip edilemedi') });
    }
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }} onPress={onClose}>
        <Pressable onPress={(e) => e.stopPropagation()} style={{ backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, paddingBottom: 32 }}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>#{channel.name} duyurularını takip et</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
            Bu kanala yazılan duyurular seçtiğin kanala da düşer. Hedef kanalda "Kanalları yönet" iznin olmalı.
          </Text>
          <SectionTitle>Sunucu</SectionTitle>
          <ChoiceRow options={guilds.map((g) => ({ value: g.id as string | null, label: g.name }))} value={guildId} onChange={setGuildId} />
          {guildId ? (
            <>
              <SectionTitle>Kanal</SectionTitle>
              <ChoiceRow options={targets.map((c) => ({ value: c.id as string | null, label: `#${c.name}` }))} value={targetId} onChange={setTargetId} />
            </>
          ) : null}
          <Pressable
            disabled={!targetId}
            onPress={() => void follow()}
            style={{ marginTop: 14, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, opacity: targetId ? 1 : 0.5 }}
          >
            <Text style={{ color: colors.primaryOn, fontWeight: '700' }}>Takip et</Text>
          </Pressable>
          <Msg msg={msg} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
