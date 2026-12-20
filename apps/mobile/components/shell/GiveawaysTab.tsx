import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { DracordClient } from '@dracord/sdk';
import type { CreateGiveawayInput, GiveawayDto } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { Button, Card, ChoiceRow, Field, Msg, Muted, NumField, SectionTitle, errText, type FormMsg } from '../form';

function left(iso: string): string {
  const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000));
  if (s >= 86400) return `${Math.floor(s / 86400)} gün ${Math.floor((s % 86400) / 3600)} sa`;
  if (s >= 3600) return `${Math.floor(s / 3600)} sa ${Math.floor((s % 3600) / 60)} dk`;
  if (s >= 60) return `${Math.floor(s / 60)} dk`;
  return `${s} sn`;
}

const DURATIONS = [
  { value: 10, label: '10 dk' },
  { value: 60, label: '1 saat' },
  { value: 360, label: '6 saat' },
  { value: 1440, label: '1 gün' },
  { value: 4320, label: '3 gün' },
  { value: 10080, label: '1 hafta' },
];

/** B7 — çekilişler (web `GiveawaysPanel` karşılığı): tek dokunuşla katıl; yetkililer başlatır, bitirir, yeniden çeker */
export function GiveawaysTab({
  client,
  guildId,
  meId,
  canHost,
}: {
  client: DracordClient;
  guildId: string;
  meId: string;
  /** MANAGE_GUILD ya da MODERATE_MEMBERS (web ile aynı) */
  canHost: boolean;
}) {
  const [channels, setChannels] = useState<Array<{ id: string; name: string }>>([]);
  const [roles, setRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void client
      .getGuildChannels(guildId)
      .then((l) => alive && setChannels(l.filter((c) => c.type === 'TEXT').map((c) => ({ id: c.id, name: c.name }))))
      .catch(() => undefined);
    void client
      .listGuildRoles(guildId)
      .then((l) => alive && setRoles(l.map((r) => ({ id: r.id, name: r.name }))))
      .catch(() => undefined);
    void client
      .getGuildMembers(guildId)
      .then((l) => alive && setNames(Object.fromEntries(l.map((m) => [m.id, m.displayName || m.username]))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, guildId]);
  const memberName = (id: string) => names[id] ?? 'üye';
  const [list, setList] = useState<GiveawayDto[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CreateGiveawayInput>({
    channelId: channels[0]?.id ?? '',
    prize: '',
    description: '',
    winnersCount: 1,
    durationMin: 1440,
    requiredRoleId: null,
  });
  const [msg, setMsg] = useState<FormMsg>(null);
  const [, setNow] = useState(0);

  useEffect(() => {
    if (!form.channelId && channels[0]) setForm((f) => ({ ...f, channelId: channels[0]!.id }));
  }, [channels, form.channelId]);

  useEffect(() => {
    let alive = true;
    void client
      .listGiveaways(guildId)
      .then((l) => alive && setList(l))
      .catch(() => alive && setList([]));
    const off = client.onGiveawayUpdate((g) => {
      if (g.guildId !== guildId) return;
      setList((prev) => {
        const cur = prev ?? [];
        const old = cur.find((x) => x.id === g.id);
        const merged = { ...g, entered: old?.entered ?? false };
        return old ? cur.map((x) => (x.id === g.id ? merged : x)) : [merged, ...cur];
      });
    });
    const tick = setInterval(() => setNow((n) => n + 1), 15_000);
    return () => {
      alive = false;
      off();
      clearInterval(tick);
    };
  }, [client, guildId]);

  const put = (g: GiveawayDto) => setList((prev) => [g, ...(prev ?? []).filter((x) => x.id !== g.id)]);
  const run = async (fn: () => Promise<GiveawayDto>) => {
    setMsg(null);
    try {
      put(await fn());
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    }
  };

  const open = (list ?? []).filter((g) => !g.endedAt);
  const ended = (list ?? []).filter((g) => g.endedAt);
  const roleOpts = [
    { value: null as string | null, label: 'Herkes' },
    ...roles.filter((r) => r.name !== '@everyone').map((r) => ({ value: r.id as string | null, label: `Yalnız ${r.name}` })),
  ];

  return (
    <ScrollView contentContainerStyle={{ padding: 12, gap: 10 }} keyboardShouldPersistTaps="handled">
      {canHost ? <Button label={creating ? 'Vazgeç' : 'Çekiliş başlat'} secondary={creating} onPress={() => setCreating((c) => !c)} /> : null}
      {creating ? (
        <Card>
          <Field value={form.prize} maxLength={120} onChangeText={(t) => setForm({ ...form, prize: t })} placeholder="Ödül (ör. 1 aylık Takviye)" accessibilityLabel="Ödül" />
          <Field value={form.description ?? ''} maxLength={300} onChangeText={(t) => setForm({ ...form, description: t })} placeholder="Açıklama (isteğe bağlı)" accessibilityLabel="Açıklama" />
          <Muted>Duyuru kanalı</Muted>
          <ChoiceRow options={channels.map((c) => ({ value: c.id, label: `#${c.name}` }))} value={form.channelId} onChange={(v) => setForm({ ...form, channelId: v })} />
          <Muted>Süre</Muted>
          <ChoiceRow options={DURATIONS} value={form.durationMin} onChange={(v) => setForm({ ...form, durationMin: v })} />
          <NumField label="Kazanan sayısı" value={form.winnersCount} min={1} max={20} onChange={(v) => setForm({ ...form, winnersCount: v })} />
          <Muted>Kimler katılabilir</Muted>
          <ChoiceRow options={roleOpts} value={form.requiredRoleId ?? null} onChange={(v) => setForm({ ...form, requiredRoleId: v })} />
          <View style={{ height: 6 }} />
          <Button
            label="Başlat"
            disabled={!form.prize.trim() || !form.channelId}
            onPress={() =>
              void run(async () => {
                const g = await client.createGiveaway(guildId, { ...form, description: form.description?.trim() || null });
                setCreating(false);
                setForm({ ...form, prize: '', description: '' });
                return g;
              })
            }
          />
        </Card>
      ) : null}
      <Msg msg={msg} />
      {list === null ? <Text style={{ color: colors.textMuted }}>Yükleniyor…</Text> : null}
      {list && open.length === 0 && ended.length === 0 ? <Text style={{ color: colors.textMuted }}>Şu an çekiliş yok.</Text> : null}
      {open.map((g) => (
        <Card key={g.id}>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Text style={{ fontSize: 26 }}>🎁</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{g.prize}</Text>
              {g.description ? <Text style={{ color: colors.text }}>{g.description}</Text> : null}
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                {g.winnersCount} kazanan · {g.entrantCount} katılımcı · {left(g.endsAt)} kaldı
                {g.requiredRoleId ? ` · yalnız ${roles.find((r) => r.id === g.requiredRoleId)?.name ?? 'bir rol'}` : ''}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: !!g.entered }}
              onPress={() => void run(() => client.toggleGiveawayEntry(g.id))}
              style={{ flex: 1, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: g.entered ? colors.success : colors.primary }}
            >
              <Text style={{ color: colors.primaryOn, fontWeight: '700' }}>{g.entered ? '✓ Katıldın' : 'Katıl'}</Text>
            </Pressable>
            {canHost || g.hostId === meId ? (
              <Pressable onPress={() => void run(() => client.endGiveaway(g.id))} style={{ height: 40, paddingHorizontal: 12, justifyContent: 'center' }}>
                <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Şimdi bitir</Text>
              </Pressable>
            ) : null}
          </View>
        </Card>
      ))}
      {ended.length ? (
        <>
          <SectionTitle>Biten çekilişler</SectionTitle>
          {ended.map((g) => (
            <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surfaceHigh, borderRadius: 10, padding: 10 }}>
              <Text style={{ color: colors.text, flex: 1 }} numberOfLines={2}>
                <Text style={{ fontWeight: '700' }}>{g.prize}</Text> — {g.winnerIds.length ? g.winnerIds.map(memberName).join(', ') : 'katılan olmadı'}
              </Text>
              {(canHost || g.hostId === meId) && g.entrantCount > g.winnerIds.length ? (
                <Pressable onPress={() => void run(() => client.rerollGiveaway(g.id))}>
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Yeniden çek</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </>
      ) : null}
    </ScrollView>
  );
}
