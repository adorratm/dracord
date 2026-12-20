import { useEffect, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, Text, View } from 'react-native';
import type { ChannelSummary, GuildEventDto, GuildSummary, MemberLevelDto } from '@dracord/types';
import { useRouter } from 'expo-router';
import { guildBoostLevel } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { useAuth } from '../../lib/auth';
import { SoundsTab } from './SoundsTab';
import { StatsTab } from './StatsTab';
import { TournamentsTab } from './TournamentsTab';
import { SubscriptionsTab } from './SubscriptionsTab';
import { LfgTab } from './LfgTab';
import { ChallengesCard } from './ChallengesCard';
import { GiveawaysTab } from './GiveawaysTab';

/** Sunucu etkinlikleri + boost — web sidebar menü parity */
export function GuildExtrasSheet({
  open,
  onClose,
  guildId,
  guild,
  initialTab = 'events',
  onGuildUpdated,
  canManage = false,
  canModerate = false,
  inCall = false,
}: {
  open: boolean;
  onClose: () => void;
  guildId: string | null;
  guild: GuildSummary | null;
  initialTab?: 'events' | 'boost' | 'levels' | 'sounds' | 'stats' | 'tournaments' | 'lfg' | 'subscriptions' | 'giveaways';
  onGuildUpdated?: (g: GuildSummary) => void;
  /** MANAGE_GUILD — soundboard ses ekle/sil */
  canManage?: boolean;
  /** MODERATE_MEMBERS — çekiliş başlatma (web ile aynı) */
  canModerate?: boolean;
  /** Ses kanalındaysa kayıt kapalı */
  inCall?: boolean;
}) {
  const { client, user } = useAuth();
  const [tab, setTab] = useState<'events' | 'boost' | 'levels' | 'sounds' | 'stats' | 'tournaments' | 'lfg' | 'subscriptions' | 'giveaways'>(initialTab);
  const [board, setBoard] = useState<MemberLevelDto[]>([]);
  const [myLevel, setMyLevel] = useState<MemberLevelDto | null>(null);
  const [events, setEvents] = useState<GuildEventDto[]>([]);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [gameRooms, setGameRooms] = useState<ChannelSummary[]>([]);
  useEffect(() => {
    if (!open || !guildId || tab !== 'tournaments') return;
    void client
      .getGuildChannels(guildId)
      .then((l) => setGameRooms(l.filter((c) => c.type === 'GAME')))
      .catch(() => setGameRooms([]));
  }, [open, guildId, client, tab]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !guildId) return;
    setTab(initialTab);
    setError(null);
    void client
      .listGuildEvents(guildId)
      .then(setEvents)
      .catch((e) => setError(e instanceof Error ? e.message : 'Yüklenemedi'));
  }, [open, guildId, client, initialTab]);

  useEffect(() => {
    if (!open || !guildId || tab !== 'levels') return;
    void client.getLevelLeaderboard(guildId, { limit: 50 }).then(setBoard).catch(() => setBoard([]));
    void client.getMyLevel(guildId).then(setMyLevel).catch(() => setMyLevel(null));
  }, [open, guildId, client, tab]);

  const boostCount = guild?.boostCount ?? 0;
  const boostLevel = guild?.boostLevel ?? guildBoostLevel(boostCount);

  const doBoost = () => {
    if (!guildId) return;
    setBusy(true);
    void client
      .boostGuild(guildId)
      .then((g) => {
        onGuildUpdated?.(g);
        Alert.alert('Takviye', 'Sunucu takviye edildi.');
      })
      .catch((e) => Alert.alert('Hata', e instanceof Error ? e.message : 'Takviye başarısız'))
      .finally(() => setBusy(false));
  };

  const doUnboost = () => {
    if (!guildId) return;
    setBusy(true);
    void client
      .unboostGuild(guildId)
      .then((g) => {
        onGuildUpdated?.(g);
        Alert.alert('Takviye', 'Takviye kaldırıldı.');
      })
      .catch((e) => Alert.alert('Hata', e instanceof Error ? e.message : 'Kaldırılamadı'))
      .finally(() => setBusy(false));
  };

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}
        onPress={onClose}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{
            backgroundColor: colors.surface,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            maxHeight: '80%',
            paddingBottom: 20,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              padding: 12,
              gap: 8,
              borderBottomWidth: 1,
              borderBottomColor: colors.surfaceHigh,
            }}
          >
            <Chip label="Etkinlikler" active={tab === 'events'} onPress={() => setTab('events')} />
            <Chip label="Takviye" active={tab === 'boost'} onPress={() => setTab('boost')} />
            <Chip label="Seviyeler" active={tab === 'levels'} onPress={() => setTab('levels')} />
            <Chip label="Sesler" active={tab === 'sounds'} onPress={() => setTab('sounds')} />
            <Chip label="Takım ara" active={tab === 'lfg'} onPress={() => setTab('lfg')} />
            <Chip label="Turnuva" active={tab === 'tournaments'} onPress={() => setTab('tournaments')} />
            <Chip label="Çekiliş" active={tab === 'giveaways'} onPress={() => setTab('giveaways')} />
            <Chip label="Abonelik" active={tab === 'subscriptions'} onPress={() => setTab('subscriptions')} />
            {canManage ? <Chip label="İstatistik" active={tab === 'stats'} onPress={() => setTab('stats')} /> : null}
            <Pressable onPress={onClose} style={{ marginLeft: 'auto', padding: 8 }}>
              <Text style={{ color: colors.textMuted }}>Kapat</Text>
            </Pressable>
          </View>

          {tab === 'giveaways' && guildId && user ? (
            <GiveawaysTab client={client} guildId={guildId} meId={user.id} canHost={canManage || canModerate} />
          ) : tab === 'subscriptions' && guildId ? (
            <SubscriptionsTab client={client} guildId={guildId} />
          ) : tab === 'lfg' && guildId && user ? (
            <LfgTab client={client} guildId={guildId} meId={user.id} />
          ) : tab === 'tournaments' && guildId && user ? (
            <TournamentsTab
              client={client}
              guildId={guildId}
              meId={user.id}
              canManage={canManage}
              onPlayGame={(game) => {
                const room = gameRooms.find((c) => c.gameKind === game);
                if (!room) return undefined;
                return () => {
                  onClose();
                  router.push(`/(app)/activity/${guildId}/${room.id}`);
                };
              }}
            />
          ) : tab === 'stats' && guildId && canManage ? (
            <StatsTab client={client} guildId={guildId} />
          ) : tab === 'sounds' && guildId ? (
            <SoundsTab client={client} guildId={guildId} canManage={canManage} inCall={inCall} />
          ) : tab === 'levels' ? (
            <FlatList
              data={board}
              keyExtractor={(r) => r.userId}
              contentContainerStyle={{ padding: 12, gap: 6 }}
              ListHeaderComponent={
                myLevel ? (
                  <View>
                  {guildId ? <ChallengesCard client={client} guildId={guildId} /> : null}
                  <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.surfaceHigh, marginBottom: 8, gap: 6 }}>
                    <Text style={{ color: colors.text, fontWeight: '800' }}>
                      Senin seviyen: {myLevel.level}
                      {myLevel.rank ? `  ·  #${myLevel.rank}` : ''}
                    </Text>
                    <LevelProgress dto={myLevel} />
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                      {myLevel.messageCount} mesaj · {myLevel.voiceMinutes} dk ses
                    </Text>
                  </View>
                  </View>
                ) : guildId ? (
                  <ChallengesCard client={client} guildId={guildId} />
                ) : undefined
              }
              ListEmptyComponent={
                <Text style={{ color: colors.textMuted, padding: 8 }}>
                  Henüz kimse XP kazanmadı. Mesaj yaz, seste takıl!
                </Text>
              }
              renderItem={({ item: r }) => (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                  <Text style={{ color: colors.textMuted, width: 28, textAlign: 'right', fontWeight: '700' }}>
                    {r.rank}
                  </Text>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                      {r.displayName || r.username}
                    </Text>
                    <LevelProgress dto={r} />
                  </View>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>{r.xp} XP</Text>
                </View>
              )}
            />
          ) : tab === 'events' ? (
            <FlatList
              data={events}
              keyExtractor={(e) => e.id}
              contentContainerStyle={{ padding: 12 }}
              ListEmptyComponent={
                <Text style={{ color: colors.textMuted, padding: 8 }}>
                  {error ?? 'Planlanmış etkinlik yok'}
                </Text>
              }
              renderItem={({ item: ev }) => (
                <View
                  style={{
                    padding: 12,
                    marginBottom: 8,
                    borderRadius: 10,
                    backgroundColor: colors.surfaceHigh,
                  }}
                >
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{ev.title}</Text>
                  {ev.description ? (
                    <Text style={{ color: colors.textMuted, marginTop: 4 }} numberOfLines={3}>
                      {ev.description}
                    </Text>
                  ) : null}
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>
                    {new Date(ev.startsAt).toLocaleString('tr-TR')}
                    {ev.location ? ` · ${ev.location}` : ''}
                    {` · ${ev.status}`}
                  </Text>
                </View>
              )}
            />
          ) : (
            <View style={{ padding: 16, gap: 12 }}>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '800' }}>
                Sunucu takviyesi
              </Text>
              <Text style={{ color: colors.textMuted }}>
                Seviye {boostLevel} · {boostCount} takviye
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, lineHeight: 18 }}>
                Eşikler: 2 / 7 / 14 takviye. Nitro takviyesi hesabından düşülür.
              </Text>
              <Pressable
                disabled={busy}
                onPress={doBoost}
                style={{
                  height: 44,
                  borderRadius: 10,
                  backgroundColor: colors.primary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: busy ? 0.5 : 1,
                }}
              >
                <Text style={{ color: colors.primaryOn, fontWeight: '700' }}>Takviye et</Text>
              </Pressable>
              <Pressable
                disabled={busy}
                onPress={doUnboost}
                style={{
                  height: 44,
                  borderRadius: 10,
                  backgroundColor: colors.surfaceHigh,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: busy ? 0.5 : 1,
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>Takviyeyi kaldır</Text>
              </Pressable>
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: active ? colors.primary : colors.surfaceHigh,
      }}
    >
      <Text style={{ color: active ? colors.primaryOn : colors.text, fontWeight: '700', fontSize: 13 }}>
        {label}
      </Text>
    </Pressable>
  );
}

function LevelProgress({ dto }: { dto: Pick<MemberLevelDto, 'level' | 'xpIntoLevel' | 'xpForNext'> }) {
  const pct = dto.xpForNext > 0 ? Math.min(100, (dto.xpIntoLevel / dto.xpForNext) * 100) : 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Sv. {dto.level}</Text>
      <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surface, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: '100%', backgroundColor: colors.primary }} />
      </View>
    </View>
  );
}
