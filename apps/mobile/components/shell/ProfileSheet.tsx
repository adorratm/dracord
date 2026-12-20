import { useEffect, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import type { PublicUser, UserActivity, UserShowcaseDto } from '@dracord/types';
import { useAuth } from '../../lib/auth';
import { colors } from '@dracord/app-theme';
import { noticeDialog } from '../ConfirmModal';
import { ActivityLine } from '../ActivityLine';
import { Icon } from '../Icon';
import { UserAvatar } from '../UserAvatar';
import { useElapsedLabel } from '../../lib/formatElapsed';
import { resolveMediaUrl } from '../../lib/mediaUrl';
import { openActivityUrl } from '../../lib/openActivityUrl';
import { normalizePresence, presenceLabelTr } from '../../lib/presence';

export type ProfileAction = {
  id: string;
  label: string;
  icon?: string;
  danger?: boolean;
  onSelect: () => void;
};

/** F1 — profil efekti (web'de CSS animasyon; mobilde kart üstünde sabit süs) */
const PROFILE_FX: Record<string, string> = { sparkles: '✨', snow: '❄️', hearts: '💗', embers: '🔥', bubbles: '🫧' };
const FX_SPOTS: Array<[number, number, number]> = [
  [6, 12, 14],
  [22, 58, 10],
  [38, 20, 12],
  [55, 64, 14],
  [70, 14, 10],
  [86, 50, 13],
  [93, 8, 9],
];

const GAME_LABEL: Record<string, string> = {
  billiards: '🎱 Bilardo',
  okey: '🀄 Okey',
  bowling: '🎳 Bowling',
  tavla: '🎲 Tavla',
  blackjack: '🃏 Blackjack',
  trivia: '❓ Bilgi',
  words: '🔤 Kelime',
};

export function ProfileSheet({
  user,
  onClose,
  actions = [],
  joinedAt,
  onJoinActivity,
}: {
  user: PublicUser | null;
  onClose: () => void;
  /** Web sol tık profil + sağ tık menü aksiyonları */
  actions?: ProfileAction[];
  /** Ses kanalına katılım zamanı — süre sayacı */
  joinedAt?: string | null;
  onJoinActivity?: (activity: UserActivity) => void;
}) {
  const elapsed = useElapsedLabel(joinedAt);
  const { client } = useAuth();
  const [showcase, setShowcase] = useState<UserShowcaseDto | null>(null);
  const uid = user && !user.isBot ? user.id : null;
  useEffect(() => {
    setShowcase(null);
    if (!uid) return;
    let alive = true;
    void client
      .getUserShowcase(uid)
      .then((d) => alive && setShowcase(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, uid]);
  if (!user) return null;
  const st = normalizePresence(user.status);

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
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
            maxHeight: '85%',
            paddingBottom: 20,
          }}
        >
          <View
            style={{
              height: 96,
              backgroundColor: user.bannerColor || user.accentColor || colors.surfaceHigh,
              borderTopLeftRadius: 16,
              borderTopRightRadius: 16,
              overflow: 'hidden',
            }}
          >
            {resolveMediaUrl(user.bannerUrl) ? (
              <Image
                source={{ uri: resolveMediaUrl(user.bannerUrl)! }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="cover"
              />
            ) : null}
            {user.profileEffect && PROFILE_FX[user.profileEffect] ? (
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
                {FX_SPOTS.map(([l, t, sz], i) => (
                  <Text key={i} style={{ position: 'absolute', left: `${l}%`, top: `${t}%`, fontSize: sz, opacity: 0.75 }}>
                    {PROFILE_FX[user.profileEffect!]}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
          <View style={{ paddingHorizontal: 20, marginTop: -28 }}>
            <UserAvatar
              displayName={user.displayName}
              imageUrl={user.avatarUrl}
              size={72}
              status={st}
              decoration={user.avatarDecoration}
            />
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 22, marginTop: 10 }}>
              {user.displayName}
            </Text>
            <Text style={{ color: colors.textMuted }}>@{user.username}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 4 }}>
              {presenceLabelTr(st, user.customStatus)}
            </Text>
            {user.activity ? (
              <View
                style={{
                  marginTop: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: colors.surfaceHigh,
                  borderRadius: 10,
                  padding: 8,
                }}
              >
                {user.activity.imageUrl ? (
                  <Image
                    source={{ uri: user.activity.imageUrl }}
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 10,
                      backgroundColor: colors.surface,
                    }}
                  />
                ) : (
                  <View
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 10,
                      backgroundColor: colors.surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon
                      name={
                        user.activity.type === 'listening'
                          ? 'headphones'
                          : user.activity.type === 'watching'
                            ? 'live_tv'
                            : 'sports_esports'
                      }
                      size={32}
                      color={colors.success}
                    />
                  </View>
                )}
                <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
                  <ActivityLine
                    activity={user.activity}
                    showImage={false}
                    textStyle={{ fontSize: 14, fontWeight: '700' }}
                  />
                  {user.activity.details ? (
                    <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
                      {user.activity.details}
                    </Text>
                  ) : null}
                  {user.activity.join && onJoinActivity ? (
                    <Pressable
                      onPress={() => onJoinActivity(user.activity!)}
                      style={{ marginTop: 4 }}
                    >
                      <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                        Katıl
                      </Text>
                    </Pressable>
                  ) : user.activity.url ? (
                    <Pressable
                      onPress={() => {
                        void openActivityUrl(user.activity!.url!);
                      }}
                      style={{ marginTop: 4 }}
                    >
                      <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>
                        {user.activity.source === 'spotify'
                          ? "Spotify'da aç"
                          : user.activity.source === 'desktop'
                            ? 'Mağazada / sitede aç'
                            : 'Aç'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            ) : null}
            {elapsed ? (
              <Text style={{ color: colors.primary, fontSize: 12, marginTop: 4, fontWeight: '700' }}>
                Seste · {elapsed}
              </Text>
            ) : null}
            {showcase?.badge ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  alignSelf: 'flex-start',
                  gap: 6,
                  marginTop: 10,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 8,
                  backgroundColor: colors.surfaceHigh,
                }}
                accessibilityLabel={`${showcase.badge.name} sunucu rozeti`}
              >
                {showcase.badge.iconUrl ? (
                  <Image source={{ uri: resolveMediaUrl(showcase.badge.iconUrl) ?? showcase.badge.iconUrl }} style={{ width: 16, height: 16, borderRadius: 4 }} />
                ) : null}
                {showcase.badge.emoji ? <Text>{showcase.badge.emoji}</Text> : null}
                <Text style={{ color: colors.text, fontWeight: '800', letterSpacing: 0.5 }}>{showcase.badge.tag}</Text>
                <Text style={{ color: colors.textMuted }} numberOfLines={1}>
                  · {showcase.badge.name}
                  {showcase.level ? ` · Sv. ${showcase.level}` : ''}
                </Text>
              </View>
            ) : null}
            {user.bio ? (
              <Text style={{ color: colors.text, lineHeight: 20, marginTop: 10 }}>{user.bio}</Text>
            ) : null}
            {showcase && ((showcase.games?.length ?? 0) > 0 || (showcase.tournamentWins ?? 0) > 0) ? (
              <View style={{ marginTop: 12 }}>
                <Text style={{ color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 1, marginBottom: 6 }}>OYUNLAR</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(showcase.tournamentWins ?? 0) > 0 ? (
                    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,184,108,0.15)' }}>
                      <Text style={{ color: '#ffb86c', fontWeight: '700', fontSize: 12 }}>🏆 {showcase.tournamentWins} turnuva</Text>
                    </View>
                  ) : null}
                  {(showcase.games ?? []).map((g) => (
                    <View
                      key={g.kind}
                      accessibilityLabel={`${g.played} oyun, ${g.wins} galibiyet${g.best ? `, en iyi ${g.best.toLocaleString('tr-TR')} puan` : ''}`}
                      style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: colors.surfaceHigh }}
                    >
                      <Text style={{ color: colors.text, fontSize: 12 }}>
                        {GAME_LABEL[g.kind] ?? (g.name ? `🎮 ${g.name}` : g.kind)} · {g.wins}/{g.played}
                        {g.best ? <Text style={{ color: colors.textMuted }}>{` · 🏅 ${g.best.toLocaleString('tr-TR')}`}</Text> : null}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
            {user.roles && user.roles.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {user.roles.map((r) => (
                  <View
                    key={r.id}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: colors.surfaceHigh,
                    }}
                  >
                    <Text style={{ color: colors.text, fontSize: 11, fontWeight: '600' }}>{r.name}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          <ScrollView style={{ marginTop: 16, maxHeight: 280 }} contentContainerStyle={{ paddingHorizontal: 12, gap: 4 }}>
            {actions.map((a) => (
              <ActionRow
                key={a.id}
                icon={a.icon}
                label={a.label}
                danger={a.danger}
                onPress={() => {
                  onClose();
                  const run = a.onSelect;
                  setTimeout(() => run(), 120);
                }}
              />
            ))}
            <ActionRow icon="close" label="Kapat" muted onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ActionRow({
  label,
  onPress,
  danger,
  muted,
  icon,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  muted?: boolean;
  icon?: string;
}) {
  const color = danger ? colors.danger : muted ? colors.textMuted : colors.text;
  return (
    <Pressable
      onPress={onPress}
      style={{
        paddingVertical: 14,
        paddingHorizontal: 12,
        borderRadius: 10,
        backgroundColor: colors.surfaceHigh,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}
    >
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
      <Text style={{ color, fontWeight: '700', flex: 1 }}>{label}</Text>
    </Pressable>
  );
}

export async function copyUserId(id: string) {
  try {
    await Clipboard.setStringAsync(id);
    await noticeDialog('Kopyalandı', 'Kullanıcı ID panoya alındı');
  } catch {
    await noticeDialog('ID', id);
  }
}
