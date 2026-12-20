import { useRef, useState } from 'react';
import { Modal, PanResponder, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { SPATIAL_FAR, SPATIAL_NEAR } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { MAHALLE_ASPECT, type SpatialVoice } from '../../lib/useSpatialVoice';
import { UserAvatar } from '../UserAvatar';
import { Icon } from '../Icon';

export type MahallePerson = { id: string; displayName: string; avatarUrl?: string | null; speaking?: boolean };

/** web `SpatialRoom` ile aynı sabit yerler */
const SPOTS = [
  { x: 0.5, y: 0.55, r: 0.11, label: 'Meydan', fill: '#bd93f922', stroke: '#bd93f955', icon: '⛲' },
  { x: 0.17, y: 0.25, r: 0.09, label: 'Çay bahçesi', fill: '#50fa7b1f', stroke: '#50fa7b50', icon: '🫖' },
  { x: 0.83, y: 0.25, r: 0.09, label: 'Kahvehane', fill: '#ffb86c1f', stroke: '#ffb86c50', icon: '🎲' },
  { x: 0.17, y: 0.82, r: 0.08, label: 'Park', fill: '#8be9fd1a', stroke: '#8be9fd50', icon: '🌳' },
  { x: 0.83, y: 0.82, r: 0.08, label: 'Sahil', fill: '#ff79c61a', stroke: '#ff79c650', icon: '🌊' },
] as const;

/** D3 — Mahalle haritası (mobil): dokun/sürükle ile yürü; yakındakini yüksek, uzaktakini kısık duyarsın */
export function MahalleSheet({
  open,
  onClose,
  spatial,
  meId,
  people,
}: {
  open: boolean;
  onClose: () => void;
  spatial: SpatialVoice;
  meId: string;
  people: MahallePerson[];
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const boxRef = useRef(box);
  boxRef.current = box;
  const moveRef = useRef(spatial.moveTo);
  moveRef.current = spatial.moveTo;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const { w, h } = boxRef.current;
        if (w) moveRef.current({ x: e.nativeEvent.locationX / w, y: e.nativeEvent.locationY / h });
      },
      onPanResponderMove: (e) => {
        const { w, h } = boxRef.current;
        if (w) moveRef.current({ x: e.nativeEvent.locationX / w, y: e.nativeEvent.locationY / h });
      },
    }),
  ).current;

  const onArea = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.min(width, height * MAHALLE_ASPECT);
    setBox({ w: Math.floor(w), h: Math.floor(w / MAHALLE_ASPECT) });
  };

  const byId = new Map(people.map((p) => [p.id, p]));
  const me = byId.get(meId);
  const others = people.filter((p) => p.id !== meId);
  const outside = others.filter((p) => !spatial.positions.has(p.id));
  // kare birimde yarıçap → piksel (dikeyde en-boy oranı)
  const ring = (r: number) => ({ w: r * 2 * box.w, h: r * 2 * box.h * MAHALLE_ASPECT });

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 44, paddingHorizontal: 12, paddingBottom: 24, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 18, flex: 1 }}>🏘️ Mahalle</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat">
            <Icon name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Yakındakini yüksek, uzaktakini kısık duyarsın · yürümek için haritaya dokun ya da sürükle</Text>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={onArea}>
          {box.w ? (
            <View
              {...(spatial.enabled ? pan.panHandlers : {})}
              accessibilityLabel="Mahalle haritası"
              style={{ width: box.w, height: box.h, borderRadius: 16, overflow: 'hidden', backgroundColor: '#1b1d2b' }}
            >
              <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '52%', height: '6%', backgroundColor: '#ffffff08' }} />
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: '48.5%', width: '3%', backgroundColor: '#ffffff08' }} />
              {SPOTS.map((s) => {
                const r = ring(s.r);
                return (
                  <View
                    key={s.label}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: s.x * box.w - r.w / 2,
                      top: s.y * box.h - r.h / 2,
                      width: r.w,
                      height: r.h,
                      borderRadius: 999,
                      borderWidth: 1,
                      backgroundColor: s.fill,
                      borderColor: s.stroke,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 18, opacity: 0.8 }}>{s.icon}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 10, opacity: 0.8 }}>{s.label}</Text>
                  </View>
                );
              })}
              {spatial.enabled
                ? [SPATIAL_FAR, SPATIAL_NEAR].map((rad, i) => {
                    const r = ring(rad);
                    return (
                      <View
                        key={rad}
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: spatial.me.x * box.w - r.w / 2,
                          top: spatial.me.y * box.h - r.h / 2,
                          width: r.w,
                          height: r.h,
                          borderRadius: 999,
                          borderWidth: i === 0 ? 1 : 0,
                          borderStyle: 'dashed',
                          borderColor: 'rgba(189,147,249,0.3)',
                          backgroundColor: i === 1 ? 'rgba(189,147,249,0.1)' : 'transparent',
                        }}
                      />
                    );
                  })
                : null}
              {others.map((p) => {
                const pos = spatial.positions.get(p.id);
                if (!pos) return null;
                const g = spatial.gains.get(p.id) ?? 1;
                return <Dot key={p.id} person={p} x={pos.x * box.w} y={pos.y * box.h} dim={g < 0.05} label={g < 0.05 ? 'duyulmuyor' : `%${Math.round(g * 100)}`} />;
              })}
              {me ? <Dot person={me} x={spatial.me.x * box.w} y={spatial.me.y * box.h} self label="sen" /> : null}
              {!spatial.enabled ? (
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16, gap: 12 }}>
                  <Text style={{ color: colors.text, textAlign: 'center', fontSize: 13 }}>
                    Mahalle'de herkesin haritada bir yeri var. Yanına yürüdüğün kişileri duyarsın; uzaklaşınca ses kısılır. Mahalle'ye girmeyenler herkesi tam sesle duymaya devam eder.
                  </Text>
                  <Pressable onPress={() => spatial.setEnabled(true)} style={{ backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10 }}>
                    <Text style={{ color: colors.primaryOn, fontWeight: '700' }}>Mahalle'ye gir</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        {spatial.enabled ? (
          <Pressable onPress={() => spatial.setEnabled(false)} style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
            <Text style={{ color: colors.text, fontWeight: '600' }}>Mahalle'den çık (herkesi tam duy)</Text>
          </Pressable>
        ) : null}
        {outside.length > 0 ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>Dışarıda (tam ses): {outside.map((p) => p.displayName).join(', ')}</Text> : null}
      </View>
    </Modal>
  );
}

function Dot({ person, x, y, self, dim, label }: { person: MahallePerson; x: number; y: number; self?: boolean; dim?: boolean; label: string }) {
  const W = 96;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: x - W / 2, top: y - 20, width: W, alignItems: 'center', opacity: dim ? 0.4 : 1 }}>
      <View
        style={{
          borderRadius: 999,
          padding: 2,
          backgroundColor: person.speaking ? colors.success : self ? colors.primary : colors.surfaceHigh,
        }}
      >
        <UserAvatar displayName={person.displayName} imageUrl={person.avatarUrl} size={32} statusRing={false} />
      </View>
      <Text numberOfLines={1} style={{ marginTop: 2, maxWidth: W, color: '#fff', fontSize: 10, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 4, paddingHorizontal: 4 }}>
        {person.displayName}
        <Text style={{ color: 'rgba(255,255,255,0.6)' }}> {label}</Text>
      </Text>
    </View>
  );
}
