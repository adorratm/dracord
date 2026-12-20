import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import type { PresenceStatus } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { statusColor } from '../lib/ui';
import { resolveMediaUrl } from '../lib/mediaUrl';
import { useThemeRevision } from '../lib/theme-revision';

export const UserAvatar = memo(function UserAvatar({
  displayName,
  imageUrl,
  size = 36,
  status,
  speaking,
  statusRing = true,
  decoration,
}: {
  displayName: string;
  imageUrl?: string | null;
  size?: number;
  status?: PresenceStatus | null;
  speaking?: boolean;
  statusRing?: boolean;
  /** F1 — avatar süsü (AVATAR_DECORATIONS id); küçük boyutta (<28) çizilmez, web ile aynı */
  decoration?: string | null;
}) {
  useThemeRevision();
  const initials = (displayName || '?').slice(0, 2).toUpperCase();
  const r = size / 2;
  const dot = Math.max(10, Math.round(size * 0.32));
  const uri = resolveMediaUrl(imageUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: r,
          backgroundColor: colors.surfaceHigh,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          borderWidth: speaking ? 2 : 0,
          borderColor: speaking ? colors.primary : 'transparent',
        }}
      >
        {uri && !failed ? (
          <Image
            source={{ uri }}
            style={{ width: size, height: size }}
            onError={() => setFailed(true)}
          />
        ) : (
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: size * 0.32 }}>
            {initials}
          </Text>
        )}
      </View>
      {decoration && size >= 28 ? <DecorationRing id={decoration} size={size} /> : null}
      {statusRing && status ? (
        <View
          style={{
            position: 'absolute',
            right: -1,
            bottom: -1,
            width: dot,
            height: dot,
            borderRadius: dot / 2,
            backgroundColor: statusColor[status] ?? colors.offline,
            borderWidth: 2,
            borderColor: colors.surface,
          }}
        />
      ) : null}
    </View>
  );
});

/** web `avatar-deco--*` renkleri (packages/ui/src/lib/profile-decor.ts) */
const DECO_COLORS: Record<string, string[]> = {
  neon: ['#ff79c6', '#bd93f9', '#8be9fd', '#50fa7b', '#ff79c6'],
  dracula: ['#bd93f9', '#6272a4', '#ff79c6', '#6272a4', '#bd93f9'],
  fire: ['#ff5555', '#ffb86c', '#f1fa8c', '#ffb86c', '#ff5555'],
  ice: ['#e0fbff', '#8be9fd', '#5bc0eb', '#e0fbff', '#8be9fd'],
  sakura: ['#ffd1dc', '#ff9ec7', '#ffffff', '#ff9ec7', '#ffd1dc'],
  galaxy: ['#1b1464', '#6a0dad', '#c471ed', '#12c2e9', '#1b1464'],
  gold: ['#b8860b', '#ffd700', '#fff4b0', '#ffd700', '#b8860b'],
  rainbow: ['#ff0000', '#ffa500', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ee82ee', '#ff0000'],
};

/** Dönen renkli halka (web'de halka değil renkler döner; burada halka döner, görünüş aynı) */
function DecorationRing({ id, size }: { id: string; size: number }) {
  const stops = DECO_COLORS[id];
  const spin = useRef(new Animated.Value(0)).current;
  // Liste/mesaj boyutunda sabit halka (onlarca döngü çalışmasın); profil kartında döner
  const animate = size >= 56;
  useEffect(() => {
    if (!animate) return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 6000, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin, animate]);
  if (!stops) return null;
  const stroke = Math.max(2, Math.round(size * 0.08));
  const outer = size + stroke * 2;
  const r = (outer - stroke) / 2;
  const gid = `deco-${id}`;
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', left: -stroke, top: -stroke, width: outer, height: outer, transform: [{ rotate }] }}
    >
      <Svg width={outer} height={outer}>
        <Defs>
          <LinearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            {stops.map((c, i) => (
              <Stop key={i} offset={i / (stops.length - 1)} stopColor={c} />
            ))}
          </LinearGradient>
        </Defs>
        <Circle cx={outer / 2} cy={outer / 2} r={r} stroke={`url(#${gid})`} strokeWidth={stroke} fill="none" />
      </Svg>
    </Animated.View>
  );
}
