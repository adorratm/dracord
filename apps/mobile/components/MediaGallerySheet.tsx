import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, Modal, Pressable, Text, View, useWindowDimensions } from 'react-native';
import type { MediaGalleryItem, MediaGalleryKind } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { useAuth } from '../lib/auth';
import { resolveMediaUrl } from '../lib/mediaUrl';
import { Icon } from './Icon';
import { ChoiceRow } from './form';

const TABS: Array<{ value: MediaGalleryKind; label: string }> = [
  { value: 'image', label: 'Görseller' },
  { value: 'video', label: 'Videolar' },
  { value: 'file', label: 'Dosyalar' },
];

const size = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const day = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
};

/** G1 — kanalda paylaşılan tüm görsel, video ve dosyalar; dokun → mesajına git (web `MediaGalleryModal`) */
export function MediaGallerySheet({
  channelId,
  channelName,
  open,
  onClose,
  onJump,
}: {
  channelId: string;
  channelName?: string;
  open: boolean;
  onClose: () => void;
  onJump?: (messageId: string) => void;
}) {
  const { client } = useAuth();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<MediaGalleryKind>('image');
  const [items, setItems] = useState<MediaGalleryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (kind: MediaGalleryKind, before: string | null, reset: boolean) => {
      setBusy(true);
      setError(null);
      try {
        const page = await client.listChannelMedia(channelId, kind, before);
        setItems((prev) => (reset ? page.items : [...prev, ...page.items]));
        setCursor(page.nextCursor);
        setDone(!page.nextCursor);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Yüklenemedi');
      } finally {
        setBusy(false);
      }
    },
    [client, channelId],
  );

  useEffect(() => {
    if (!open) return;
    setItems([]);
    setCursor(null);
    setDone(false);
    void load(tab, null, true);
  }, [open, tab, load]);

  const cols = tab === 'file' ? 1 : 3;
  const cell = Math.floor((width - 24 - (cols - 1) * 6) / cols);
  const jump = (m: MediaGalleryItem) => {
    onClose();
    onJump?.(m.messageId);
  };

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 44 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8 }}>
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17, flex: 1 }} numberOfLines={1}>
            {channelName ? `#${channelName} · medya` : 'Medya'}
          </Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Kapat">
            <Icon name="close" size={22} color={colors.text} />
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
          <ChoiceRow options={TABS} value={tab} onChange={setTab} />
        </View>
        {error ? <Text style={{ color: colors.danger, paddingHorizontal: 12 }}>{error}</Text> : null}
        <FlatList
          key={cols}
          data={items}
          numColumns={cols}
          keyExtractor={(m) => `${m.messageId}:${m.attachment.id}`}
          contentContainerStyle={{ padding: 12, gap: 6 }}
          columnWrapperStyle={cols > 1 ? { gap: 6 } : undefined}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (!busy && !done && cursor) void load(tab, cursor, false);
          }}
          ListEmptyComponent={
            busy ? undefined : <Text style={{ color: colors.textMuted }}>Bu kanalda henüz {TABS.find((t) => t.value === tab)?.label.toLowerCase()} yok.</Text>
          }
          ListFooterComponent={busy ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} /> : undefined}
          renderItem={({ item: m }) => {
            const uri = resolveMediaUrl(m.attachment.url) ?? m.attachment.url;
            if (tab === 'image') {
              return (
                <Pressable onPress={() => jump(m)} accessibilityLabel={`${m.authorName} · ${m.attachment.filename}`}>
                  <Image source={{ uri }} style={{ width: cell, height: cell, borderRadius: 8, backgroundColor: colors.surfaceHigh }} />
                </Pressable>
              );
            }
            if (tab === 'video') {
              return (
                <Pressable
                  onPress={() => jump(m)}
                  style={{ width: cell, height: cell, borderRadius: 8, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center', padding: 6 }}
                  accessibilityLabel={`${m.authorName} · ${m.attachment.filename}`}
                >
                  <Icon name="play_circle" size={30} color={colors.text} />
                  <Text style={{ color: colors.textMuted, fontSize: 10, marginTop: 4 }} numberOfLines={1}>
                    {m.attachment.filename}
                  </Text>
                </Pressable>
              );
            }
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surfaceHigh, borderRadius: 10, padding: 10 }}>
                <Icon name="description" size={22} color={colors.textMuted} />
                <Pressable style={{ flex: 1 }} onPress={() => jump(m)}>
                  <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                    {m.attachment.filename}
                  </Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    {size(m.attachment.size)} · {m.authorName} · {day(m.createdAt)}
                  </Text>
                </Pressable>
                <Pressable onPress={() => void Linking.openURL(uri)} hitSlop={8} accessibilityLabel="İndir">
                  <Icon name="download" size={20} color={colors.primary} />
                </Pressable>
              </View>
            );
          }}
        />
      </View>
    </Modal>
  );
}
