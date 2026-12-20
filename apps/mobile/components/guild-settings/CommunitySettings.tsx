import { useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import type { DracordClient } from '@dracord/sdk';
import {
  AUTOMOD_LIMITS,
  AUTOMOD_REASON_TR,
  FAQ_LIMITS,
  GUILD_BADGE_LIMITS,
  VANITY_LIMITS,
  automodCheckContent,
  faqBestMatch,
  isSafeAutomodRegex,
  normalizeBadgeEmoji,
  normalizeBadgeTag,
  normalizeVanityCode,
  type AutomodEventDto,
  type AutomodRule,
  type GuildAutomodConfigDto,
  type GuildBirthdayConfig,
  type GuildFaqConfigDto,
  type GuildFaqEntry,
  type GuildStarboardConfig,
  type GuildSummary,
  type StreamAlertsListDto,
  type StreamPlatform,
} from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { Button, Card, ChoiceRow, Field, Msg, Muted, MultiChips, NumField, SectionTitle, ToggleRow, errText, type FormMsg } from '../form';

type Named = { id: string; name: string };
type RoleRef = Named & { permissions?: string[] };

/** web `isSelfAssignableRole` ile aynı (API de bunu denetler) */
const SAFE_PERMS = new Set(['VIEW_CHANNELS', 'SEND_MESSAGES', 'CREATE_POLLS', 'ADD_REACTIONS']);
const isSelfAssignableRole = (r: RoleRef) => r.name !== '@everyone' && (r.permissions ?? []).every((p) => SAFE_PERMS.has(p));

const SITE = 'https://dracord.com.tr';

/**
 * Sunucu ayarları › Topluluk — web/desktop'taki B3/B7/B9/D2/D4 ayarlarının mobil karşılığı:
 * tanıtım sayfası + rozet, doğum günleri, yıldız panosu, otomatik moderasyon, SSS ve Draco.
 */
export function CommunitySettings({
  client,
  guild,
  channels,
  roles,
  onGuildUpdated,
}: {
  client: DracordClient;
  guild: GuildSummary;
  channels: Named[];
  roles: RoleRef[];
  onGuildUpdated: (g: GuildSummary) => void;
}) {
  const [section, setSection] = useState<'page' | 'birthdays' | 'starboard' | 'automod' | 'faq' | 'streams'>('page');
  return (
    <View>
      <ChoiceRow
        options={[
          { value: 'page' as const, label: 'Tanıtım & rozet' },
          { value: 'automod' as const, label: 'Otomatik moderasyon' },
          { value: 'faq' as const, label: 'SSS ve Draco' },
          { value: 'streams' as const, label: 'Yayın bildirimleri' },
          { value: 'starboard' as const, label: 'Yıldız panosu' },
          { value: 'birthdays' as const, label: 'Doğum günleri' },
        ]}
        value={section}
        onChange={setSection}
      />
      <View style={{ height: 8 }} />
      {section === 'page' ? <PublicPageSection client={client} guild={guild} onSaved={onGuildUpdated} /> : null}
      {section === 'birthdays' ? <BirthdaysSection client={client} guildId={guild.id} channels={channels} roles={roles} /> : null}
      {section === 'starboard' ? <StarboardSection client={client} guildId={guild.id} channels={channels} /> : null}
      {section === 'automod' ? <AutomodSection client={client} guildId={guild.id} channels={channels} roles={roles} /> : null}
      {section === 'faq' ? <FaqSection client={client} guildId={guild.id} channels={channels} /> : null}
      {section === 'streams' ? <StreamAlertsSection client={client} guildId={guild.id} channels={channels} /> : null}
    </View>
  );
}

// ── B3 tanıtım sayfası + özel adres + B4 sunucu rozeti ──
function PublicPageSection({ client, guild, onSaved }: { client: DracordClient; guild: GuildSummary; onSaved: (g: GuildSummary) => void }) {
  const [code, setCode] = useState(guild.vanityCode ?? '');
  const [desc, setDesc] = useState(guild.publicDescription ?? '');
  const [pub, setPub] = useState(Boolean(guild.publicPage));
  const [tag, setTag] = useState(guild.badgeTag ?? '');
  const [emoji, setEmoji] = useState(guild.badgeEmoji ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<FormMsg>(null);

  useEffect(() => {
    setCode(guild.vanityCode ?? '');
    setDesc(guild.publicDescription ?? '');
    setPub(Boolean(guild.publicPage));
    setTag(guild.badgeTag ?? '');
    setEmoji(guild.badgeEmoji ?? '');
  }, [guild.id, guild.vanityCode, guild.publicDescription, guild.publicPage, guild.badgeTag, guild.badgeEmoji]);

  const normalized = code.trim() ? normalizeVanityCode(code) : null;
  const invalid = Boolean(code.trim()) && !normalized;
  const tagNorm = tag.trim() ? normalizeBadgeTag(tag) : null;
  const tagInvalid = Boolean(tag.trim()) && !tagNorm;
  const emojiNorm = normalizeBadgeEmoji(emoji);
  const emojiInvalid = Boolean(emoji.trim()) && !emojiNorm;
  const dirty =
    (tagNorm ?? '') !== (guild.badgeTag ?? '') ||
    (emojiNorm ?? '') !== (guild.badgeEmoji ?? '') ||
    (normalized ?? '') !== (guild.vanityCode ?? '') ||
    desc.trim() !== (guild.publicDescription ?? '') ||
    pub !== Boolean(guild.publicPage);
  const live = guild.vanityCode ? `${SITE}/s/${guild.vanityCode}` : null;
  const invite = guild.vanityCode ? `${SITE}/invite/${guild.vanityCode}` : null;

  const save = async () => {
    if (invalid || tagInvalid || emojiInvalid) return;
    setBusy(true);
    setMsg(null);
    try {
      const g = await client.updateGuild(guild.id, {
        vanityCode: normalized,
        publicDescription: desc.trim() || null,
        publicPage: normalized ? pub : false,
        badgeTag: tagNorm,
        badgeEmoji: emojiNorm,
      });
      onSaved(g);
      setMsg({ ok: true, text: 'Kaydedildi.' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <SectionTitle hint="Bu adres aynı zamanda süresiz davet bağlantısıdır.">Özel adres</SectionTitle>
      <Field
        value={code}
        onChangeText={setCode}
        maxLength={VANITY_LIMITS.max + 4}
        placeholder="sunucu-adi"
        autoCapitalize="none"
        autoCorrect={false}
        label="dracord.com.tr/s/"
      />
      {invalid ? (
        <Muted danger>{`${VANITY_LIMITS.min}–${VANITY_LIMITS.max} karakter; a-z, 0-9 ve tire. Ayrılmış kelimeler kullanılamaz.`}</Muted>
      ) : normalized && normalized !== code.trim() ? (
        <Muted>Şöyle kaydedilecek: {normalized}</Muted>
      ) : null}
      <ToggleRow
        label="Tanıtım sayfasını herkese aç"
        desc="Giriş yapmamış kişiler de sunucu adını, açıklamayı, üye sayısını ve açık metin kanallarının adlarını görür. Mesajlar asla görünmez."
        value={pub && Boolean(normalized)}
        disabled={!normalized}
        onChange={setPub}
      />
      <Field
        label={`Tanıtım metni (${desc.length}/${VANITY_LIMITS.descMax})`}
        value={desc}
        onChangeText={(t) => setDesc(t.slice(0, VANITY_LIMITS.descMax))}
        multiline
        placeholder="Sunucun ne hakkında? Kimler katılmalı?"
      />

      <SectionTitle hint="Üyeler bu rozeti profillerinde gösterebilir (Ayarlar › Profil). Etiketi boşaltırsan rozet kapanır.">Sunucu rozeti</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <View style={{ width: 80 }}>
          <Field label="Emoji" value={emoji} onChangeText={setEmoji} maxLength={GUILD_BADGE_LIMITS.emojiMax} placeholder="🐉" style={{ textAlign: 'center' }} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Etiket" value={tag} onChangeText={setTag} maxLength={GUILD_BADGE_LIMITS.tagMax + 2} placeholder="TAG" autoCapitalize="characters" autoCorrect={false} />
        </View>
        {tagNorm ? (
          <View style={{ marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, backgroundColor: colors.surfaceHigh }}>
            {emojiNorm ? <Text>{emojiNorm}</Text> : null}
            <Text style={{ color: colors.text, fontWeight: '800', fontSize: 12 }}>{tagNorm}</Text>
          </View>
        ) : null}
      </View>
      {tagInvalid ? <Muted danger>{`Etiket ${GUILD_BADGE_LIMITS.tagMin}–${GUILD_BADGE_LIMITS.tagMax} harf/rakam olmalı.`}</Muted> : null}
      {emojiInvalid ? <Muted danger>Simge tek bir emoji olmalı.</Muted> : null}

      <View style={{ gap: 8, marginTop: 12 }}>
        <Button label={busy ? 'Kaydediliyor…' : 'Kaydet'} disabled={!dirty || invalid || tagInvalid || emojiInvalid || busy} onPress={() => void save()} />
        {live && guild.publicPage ? <Button secondary label="Sayfayı aç" onPress={() => void Linking.openURL(live)} /> : null}
        {invite ? (
          <Button
            secondary
            label="Davet bağlantısını kopyala"
            onPress={() => void Clipboard.setStringAsync(invite).then(() => setMsg({ ok: true, text: 'Kopyalandı' }))}
          />
        ) : null}
        <Msg msg={msg} />
      </View>
    </View>
  );
}

// ── B7 doğum günleri ──
function BirthdaysSection({ client, guildId, channels, roles }: { client: DracordClient; guildId: string; channels: Named[]; roles: RoleRef[] }) {
  const [cfg, setCfg] = useState<GuildBirthdayConfig | null>(null);
  const [msg, setMsg] = useState<FormMsg>(null);
  useEffect(() => {
    void client.getGuildBirthdays(guildId).then(setCfg).catch((e) => setMsg({ ok: false, text: errText(e, 'Yüklenemedi') }));
  }, [client, guildId]);
  if (!cfg) return msg ? <Msg msg={msg} /> : <Muted>Yükleniyor…</Muted>;
  const save = async (next: GuildBirthdayConfig) => {
    setCfg(next);
    setMsg(null);
    try {
      setCfg(await client.updateGuildBirthdays(guildId, next));
      setMsg({ ok: true, text: 'Kaydedildi' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    }
  };
  return (
    <View>
      <ToggleRow
        label="Doğum günlerini kutla"
        desc="Doğum gününü paylaşan üyeler o gün saat 09:00'da seçtiğin kanalda kutlanır."
        value={cfg.enabled}
        onChange={(v) => void save({ ...cfg, enabled: v })}
      />
      <SectionTitle>Kutlama kanalı</SectionTitle>
      <ChoiceRow
        options={[{ value: null as string | null, label: 'Seçilmedi' }, ...channels.map((c) => ({ value: c.id as string | null, label: `#${c.name}` }))]}
        value={cfg.channelId ?? null}
        onChange={(v) => void save({ ...cfg, channelId: v })}
      />
      <SectionTitle>Günün rolü</SectionTitle>
      <ChoiceRow
        options={[
          { value: null as string | null, label: 'Rol verme' },
          ...roles.filter(isSelfAssignableRole).map((r) => ({ value: r.id as string | null, label: `${r.name} (o gün)` })),
        ]}
        value={cfg.roleId ?? null}
        onChange={(v) => void save({ ...cfg, roleId: v })}
      />
      <Msg msg={msg} />
    </View>
  );
}

// ── B9 yıldız panosu ──
function StarboardSection({ client, guildId, channels }: { client: DracordClient; guildId: string; channels: Named[] }) {
  const [cfg, setCfg] = useState<GuildStarboardConfig | null>(null);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<FormMsg>(null);
  useEffect(() => {
    void client
      .getStarboard(guildId)
      .then((c) => {
        setCfg(c);
        setSaved(JSON.stringify(c));
      })
      .catch((e) => setMsg({ ok: false, text: errText(e, 'Yüklenemedi') }));
  }, [client, guildId]);
  if (!cfg) return msg ? <Msg msg={msg} /> : <Muted>Yükleniyor…</Muted>;
  const dirty = JSON.stringify(cfg) !== saved;
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const c = await client.updateStarboard(guildId, cfg);
      setCfg(c);
      setSaved(JSON.stringify(c));
      setMsg({ ok: true, text: 'Kaydedildi' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View>
      <ToggleRow
        label="Yıldız panosu açık"
        desc="Bir mesaj seçtiğin emojiden yeterince tepki alınca pano kanalına kopyalanır; sayı canlı güncellenir."
        value={cfg.enabled}
        onChange={(v) => setCfg({ ...cfg, enabled: v })}
      />
      <SectionTitle>Pano kanalı</SectionTitle>
      <ChoiceRow
        options={[{ value: null as string | null, label: 'Seçilmedi' }, ...channels.map((c) => ({ value: c.id as string | null, label: `#${c.name}` }))]}
        value={cfg.channelId ?? null}
        onChange={(v) => setCfg({ ...cfg, channelId: v })}
      />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
        <View style={{ width: 80 }}>
          <Field label="Emoji" value={cfg.emoji} maxLength={8} onChangeText={(t) => setCfg({ ...cfg, emoji: t })} style={{ textAlign: 'center' }} />
        </View>
        <View style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: 8 }}>
          <NumField label="Gereken tepki" value={cfg.threshold} min={1} max={50} onChange={(v) => setCfg({ ...cfg, threshold: v })} />
        </View>
      </View>
      <SectionTitle hint="Seçili kanallardaki mesajlar panoya düşmez.">{`Hariç kanallar (${cfg.ignoredChannelIds.length})`}</SectionTitle>
      <MultiChips
        items={channels}
        prefix="#"
        danger
        selected={cfg.ignoredChannelIds}
        onToggle={(id) =>
          setCfg({
            ...cfg,
            ignoredChannelIds: cfg.ignoredChannelIds.includes(id) ? cfg.ignoredChannelIds.filter((x) => x !== id) : [...cfg.ignoredChannelIds, id],
          })
        }
      />
      <View style={{ marginTop: 12 }}>
        <Button label={busy ? 'Kaydediliyor…' : 'Kaydet'} disabled={!dirty || busy} onPress={() => void save()} />
        <Msg msg={msg} />
      </View>
    </View>
  );
}

// ── D2 otomatik moderasyon ──
function AutomodSection({ client, guildId, channels, roles }: { client: DracordClient; guildId: string; channels: Named[]; roles: RoleRef[] }) {
  const [cfg, setCfg] = useState<GuildAutomodConfigDto | null>(null);
  const [saved, setSaved] = useState('');
  const [events, setEvents] = useState<AutomodEventDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<FormMsg>(null);
  const [newKind, setNewKind] = useState<AutomodRule['kind']>('word');
  const [newPattern, setNewPattern] = useState('');
  const [test, setTest] = useState('');

  useEffect(() => {
    void client
      .getAutomodConfig(guildId)
      .then((c) => {
        setCfg(c);
        setSaved(JSON.stringify(c));
      })
      .catch((e) => setMsg({ ok: false, text: errText(e, 'Yüklenemedi') }));
    void client.listAutomodEvents(guildId, 30).then(setEvents).catch(() => setEvents([]));
  }, [client, guildId]);

  const testHit = useMemo(() => (cfg && test.trim() ? automodCheckContent(test, cfg) : null), [cfg, test]);
  if (!cfg) return msg ? <Msg msg={msg} /> : <Muted>Yükleniyor…</Muted>;

  const dirty = JSON.stringify(cfg) !== saved;
  const on = cfg.enabled;
  const set = (p: Partial<GuildAutomodConfigDto>) => setCfg({ ...cfg, ...p });
  const setSpam = (p: Partial<GuildAutomodConfigDto['spam']>) => setCfg({ ...cfg, spam: { ...cfg.spam, ...p } });
  const setTo = (p: Partial<GuildAutomodConfigDto['timeout']>) => setCfg({ ...cfg, timeout: { ...cfg.timeout, ...p } });
  const newInvalid = newKind === 'regex' && newPattern.trim() !== '' && !isSafeAutomodRegex(newPattern.trim());
  const toggleId = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(0, AUTOMOD_LIMITS.exempt));
  const addRule = () => {
    if (!newPattern.trim() || newInvalid || cfg.rules.length >= AUTOMOD_LIMITS.rules) return;
    set({ rules: [...cfg.rules, { id: `n${Date.now()}`, kind: newKind, pattern: newPattern.trim() }] });
    setNewPattern('');
  };
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { guildId: _g, ...patch } = cfg;
      const c = await client.updateAutomodConfig(guildId, patch);
      setCfg(c);
      setSaved(JSON.stringify(c));
      setMsg({ ok: true, text: 'Kaydedildi.' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <ToggleRow
        label="Otomatik moderasyonu aç"
        desc="Kurallara uymayan mesajlar gönderilmeden engellenir; kişiye nedeni söylenir. Mesajları yönetebilen üyeler muaftır."
        value={on}
        onChange={(v) => set({ enabled: v })}
      />
      <View style={{ opacity: on ? 1 : 0.6 }}>
        <SectionTitle hint="Büyük/küçük harf, Türkçe karakter, araya nokta koyma ve rakamla yazma hilelerine karşı eşleşir.">Yasaklı kelime ve kalıplar</SectionTitle>
        <ChoiceRow
          options={[
            { value: 'word' as const, label: 'Kelime / ifade' },
            { value: 'regex' as const, label: 'Düzenli ifade' },
          ]}
          value={newKind}
          onChange={setNewKind}
        />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <View style={{ flex: 1 }}>
            <Field
              value={newPattern}
              maxLength={AUTOMOD_LIMITS.patternMax}
              onChangeText={setNewPattern}
              placeholder={newKind === 'word' ? 'ör. kumar sitesi' : 'ör. b[e3]t\\d{3}'}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={addRule}
              returnKeyType="done"
            />
          </View>
          <View style={{ width: 80 }}>
            <Button secondary label="Ekle" disabled={!newPattern.trim() || newInvalid || cfg.rules.length >= AUTOMOD_LIMITS.rules} onPress={addRule} />
          </View>
        </View>
        {newInvalid ? <Muted danger>Geçersiz ya da yavaşlatabilecek düzenli ifade (iç içe tekrar, geri başvuru).</Muted> : null}
        {cfg.rules.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {cfg.rules.map((r) => (
              <Pressable
                key={r.id}
                onPress={() => set({ rules: cfg.rules.filter((x) => x.id !== r.id) })}
                accessibilityLabel={`${r.pattern} kaldır`}
                style={{ flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.surfaceHigh, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 }}
              >
                <Text style={{ color: colors.text, fontFamily: r.kind === 'regex' ? 'monospace' : undefined }}>{r.kind === 'regex' ? `/${r.pattern}/` : r.pattern}</Text>
                <Text style={{ color: colors.textMuted }}>✕</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <Muted>Kural yok.</Muted>
        )}

        <SectionTitle hint="0 = o kontrol kapalı. Büyük harf %100 = kapalı.">Spam koruması</SectionTitle>
        <ToggleRow label="Spam sezgileri" value={cfg.spam.enabled} onChange={(v) => setSpam({ enabled: v })} />
        <NumField label="10 sn'de en fazla mesaj" value={cfg.spam.maxPerTenSeconds} min={0} max={60} onChange={(v) => setSpam({ maxPerTenSeconds: v })} disabled={!cfg.spam.enabled} />
        <NumField label="30 sn'de aynı mesaj" value={cfg.spam.maxDuplicates} min={0} max={20} onChange={(v) => setSpam({ maxDuplicates: v })} disabled={!cfg.spam.enabled} />
        <NumField label="En fazla etiket" value={cfg.spam.maxMentions} min={0} max={50} onChange={(v) => setSpam({ maxMentions: v })} disabled={!cfg.spam.enabled} />
        <NumField label="En fazla bağlantı" value={cfg.spam.maxLinks} min={0} max={50} onChange={(v) => setSpam({ maxLinks: v })} disabled={!cfg.spam.enabled} />
        <NumField
          label="Büyük harf sınırı"
          value={Math.round(cfg.spam.capsRatio * 100)}
          min={50}
          max={100}
          suffix="%"
          onChange={(v) => setSpam({ capsRatio: v / 100 })}
          disabled={!cfg.spam.enabled}
        />
        <ToggleRow
          label="Başka sunucu davetlerini engelle"
          desc="Kendi özel adresine giden davet serbest."
          value={cfg.spam.blockInvites}
          onChange={(v) => setSpam({ blockInvites: v })}
          disabled={!cfg.spam.enabled}
        />
        <ToggleRow label="Bozuk (zalgo) metni engelle" value={cfg.spam.blockZalgo} onChange={(v) => setSpam({ blockZalgo: v })} disabled={!cfg.spam.enabled} />

        <SectionTitle>Tekrarlayan ihlal</SectionTitle>
        <ToggleRow label="Otomatik zaman aşımı" value={cfg.timeout.enabled} onChange={(v) => setTo({ enabled: v })} />
        <NumField label="İhlal sayısı" value={cfg.timeout.violations} min={1} max={20} onChange={(v) => setTo({ violations: v })} disabled={!cfg.timeout.enabled} />
        <NumField label="Süre içinde" value={cfg.timeout.windowMinutes} min={1} max={120} suffix="dk" onChange={(v) => setTo({ windowMinutes: v })} disabled={!cfg.timeout.enabled} />
        <NumField label="Susturma" value={cfg.timeout.minutes} min={1} max={10080} suffix="dk" onChange={(v) => setTo({ minutes: v })} disabled={!cfg.timeout.enabled} />

        <SectionTitle hint="Seçili roller ve kanallar kurallardan muaf.">Muafiyetler</SectionTitle>
        <MultiChips
          items={roles.filter((r) => r.name !== '@everyone')}
          prefix="@"
          selected={cfg.exemptRoleIds}
          onToggle={(id) => set({ exemptRoleIds: toggleId(cfg.exemptRoleIds, id) })}
        />
        <View style={{ height: 6 }} />
        <MultiChips items={channels} prefix="#" selected={cfg.exemptChannelIds} onToggle={(id) => set({ exemptChannelIds: toggleId(cfg.exemptChannelIds, id) })} />
      </View>

      <SectionTitle>Dene</SectionTitle>
      <Field value={test} onChangeText={setTest} placeholder="Örnek mesaj yaz — kaydetmeden önce kuralları sına" />
      {test.trim() ? (
        <Muted danger={Boolean(testHit)}>
          {testHit
            ? `Engellenir: ${AUTOMOD_REASON_TR[testHit.reason]}${testHit.detail ? ` (${testHit.detail})` : ''}`
            : 'Geçer (hız/tekrar kontrolleri gerçek gönderimde yapılır).'}
        </Muted>
      ) : null}

      <View style={{ marginTop: 12 }}>
        <Button label={busy ? 'Kaydediliyor…' : 'Kaydet'} disabled={!dirty || busy} onPress={() => void save()} />
        <Msg msg={msg} />
      </View>

      <SectionTitle>Son engellenenler</SectionTitle>
      {events === null ? <Muted>Yükleniyor…</Muted> : events.length === 0 ? <Muted>Henüz engellenen mesaj yok.</Muted> : null}
      {(events ?? []).map((e) => (
        <View key={e.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.surfaceHigh }}>
          <Text style={{ color: colors.text, fontSize: 13 }}>
            <Text style={{ fontWeight: '700' }}>{e.userName}</Text> · {AUTOMOD_REASON_TR[e.reason]}
            {e.action === 'timeout' ? ' · susturuldu' : ''}
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={1}>
            {new Date(e.createdAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} — {e.preview}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ── D4 sunucu SSS (Draco /sss) ──
function FaqSection({ client, guildId, channels }: { client: DracordClient; guildId: string; channels: Named[] }) {
  const [cfg, setCfg] = useState<GuildFaqConfigDto | null>(null);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<FormMsg>(null);
  const [test, setTest] = useState('');
  useEffect(() => {
    void client
      .getGuildFaq(guildId)
      .then((c) => {
        setCfg(c);
        setSaved(JSON.stringify(c));
      })
      .catch((e) => setMsg({ ok: false, text: errText(e, 'Yüklenemedi') }));
  }, [client, guildId]);
  if (!cfg) return msg ? <Msg msg={msg} /> : <Muted>Yükleniyor…</Muted>;
  const dirty = JSON.stringify(cfg) !== saved;
  const setEntry = (id: string, p: Partial<GuildFaqEntry>) => setCfg({ ...cfg, entries: cfg.entries.map((e) => (e.id === id ? { ...e, ...p } : e)) });
  const hit = test.trim() ? faqBestMatch(test, cfg.entries) : null;
  const save = () => {
    setBusy(true);
    setMsg(null);
    const { guildId: _g, ...patch } = cfg;
    void client
      .updateGuildFaq(guildId, { ...patch, entries: patch.entries.filter((e) => e.question.trim() && e.answer.trim()) })
      .then((c) => {
        setCfg(c);
        setSaved(JSON.stringify(c));
        setMsg({ ok: true, text: 'Kaydedildi.' });
      })
      .catch((e) => setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') }))
      .finally(() => setBusy(false));
  };
  return (
    <View>
      <Muted>Üyeler /sss &lt;soru&gt; yazınca Draco en uygun cevabı verir. Sorudaki kelimeler ve anahtar kelimeler eşleşir (yapay zekâ yok).</Muted>
      <View style={{ gap: 10, marginTop: 10 }}>
        {cfg.entries.map((e, i) => (
          <Card key={e.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: colors.textMuted, flex: 1 }}>{i + 1}. soru</Text>
              <Pressable onPress={() => setCfg({ ...cfg, entries: cfg.entries.filter((x) => x.id !== e.id) })} accessibilityLabel="Soruyu sil" hitSlop={8}>
                <Text style={{ color: colors.danger, fontWeight: '600' }}>Sil</Text>
              </Pressable>
            </View>
            <Field value={e.question} maxLength={FAQ_LIMITS.questionMax} onChangeText={(t) => setEntry(e.id, { question: t })} placeholder="Soru (ör. Rol nasıl alınır?)" />
            <Field
              value={e.keywords.join(', ')}
              onChangeText={(t) =>
                setEntry(e.id, {
                  keywords: t
                    .split(',')
                    .map((k) => k.trim())
                    .filter(Boolean)
                    .slice(0, FAQ_LIMITS.keywords),
                })
              }
              placeholder="Anahtar kelimeler, virgülle"
              autoCapitalize="none"
            />
            <Field value={e.answer} maxLength={FAQ_LIMITS.answerMax} onChangeText={(t) => setEntry(e.id, { answer: t })} placeholder="Cevap" multiline />
          </Card>
        ))}
      </View>
      <View style={{ marginTop: 10 }}>
        <Button
          secondary
          label="+ Soru ekle"
          disabled={cfg.entries.length >= FAQ_LIMITS.entries}
          onPress={() => setCfg({ ...cfg, entries: [...cfg.entries, { id: `n${Date.now().toString(36)}`, question: '', keywords: [], answer: '' }] })}
        />
      </View>
      <ToggleRow
        label="Otomatik yanıt"
        desc={'"?" ile biten bir mesaj bir soruyla güçlü eşleşirse Draco kendiliğinden cevaplar (kanal başına dakikada en fazla bir kez).'}
        value={cfg.autoAnswer}
        onChange={(v) => setCfg({ ...cfg, autoAnswer: v })}
      />
      {cfg.autoAnswer ? (
        <>
          <Muted>Yalnız bu kanallarda (hiçbiri seçilmezse tümünde):</Muted>
          <View style={{ height: 6 }} />
          <MultiChips
            items={channels}
            prefix="#"
            selected={cfg.autoChannelIds}
            onToggle={(id) =>
              setCfg({
                ...cfg,
                autoChannelIds: cfg.autoChannelIds.includes(id) ? cfg.autoChannelIds.filter((x) => x !== id) : [...cfg.autoChannelIds, id].slice(0, FAQ_LIMITS.autoChannels),
              })
            }
          />
        </>
      ) : null}
      <SectionTitle>Dene</SectionTitle>
      <Field value={test} onChangeText={setTest} placeholder="Bir soru yaz" />
      {test.trim() ? (
        <Muted>
          {hit && hit.score >= 0.4
            ? `→ ${hit.entry.question} (benzerlik %${Math.round(hit.score * 100)}${hit.score >= 0.75 ? ', otomatik yanıt verir' : ''})`
            : 'Eşleşme yok — Draco genel bilgisine bakar.'}
        </Muted>
      ) : null}
      <View style={{ marginTop: 12 }}>
        <Button label={busy ? 'Kaydediliyor…' : 'Kaydet'} disabled={!dirty || busy} onPress={save} />
        <Msg msg={msg} />
      </View>
    </View>
  );
}

// ── D7 Twitch / YouTube / Kick yayın bildirimleri ──
const PLATFORM: Record<StreamPlatform, { label: string; color: string; ink: string; placeholder: string }> = {
  youtube: { label: 'YouTube', color: '#ff0033', ink: '#ffffff', placeholder: 'youtube.com/@kanal ya da /channel/UC…' },
  twitch: { label: 'Twitch', color: '#9146ff', ink: '#ffffff', placeholder: 'twitch.tv/kullanici ya da kullanıcı adı' },
  kick: { label: 'Kick', color: '#53fc18', ink: '#0b0e0f', placeholder: 'kick.com/kanal ya da kanal adı' },
};

function StreamAlertsSection({ client, guildId, channels }: { client: DracordClient; guildId: string; channels: Named[] }) {
  const [data, setData] = useState<StreamAlertsListDto | null>(null);
  const [platform, setPlatform] = useState<StreamPlatform>('youtube');
  const [handle, setHandle] = useState('');
  const [channelId, setChannelId] = useState<string | null>(channels[0]?.id ?? null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<FormMsg>(null);

  useEffect(() => {
    let alive = true;
    client
      .listStreamAlerts(guildId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setMsg({ ok: false, text: errText(e, 'Yüklenemedi') }));
    return () => {
      alive = false;
    };
  }, [client, guildId]);
  useEffect(() => {
    if (!channelId && channels[0]) setChannelId(channels[0].id);
  }, [channels, channelId]);

  const act = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const t = await fn();
      if (t) setMsg({ ok: true, text: t });
    } catch (e) {
      setMsg({ ok: false, text: errText(e) });
    } finally {
      setBusy(null);
    }
  };
  if (!data) return msg ? <Msg msg={msg} /> : <Muted>Yükleniyor…</Muted>;
  const chName = (id: string) => channels.find((c) => c.id === id)?.name ?? 'silinmiş kanal';
  const full = data.alerts.length >= data.max;
  const platformOff = (platform === 'twitch' && !data.twitchEnabled) || (platform === 'kick' && !data.kickEnabled);

  return (
    <View>
      <Card>
        <ChoiceRow
          options={(['youtube', 'twitch', 'kick'] as const).map((p) => ({ value: p, label: PLATFORM[p].label }))}
          value={platform}
          onChange={setPlatform}
        />
        <View style={{ height: 6 }} />
        <Field value={handle} onChangeText={setHandle} placeholder={PLATFORM[platform].placeholder} autoCapitalize="none" autoCorrect={false} maxLength={200} accessibilityLabel="Yayıncı" />
        <Muted>Bildirim kanalı</Muted>
        <ChoiceRow options={channels.map((c) => ({ value: c.id as string | null, label: `#${c.name}` }))} value={channelId} onChange={setChannelId} />
        <View style={{ height: 6 }} />
        <Field value={message} onChangeText={setMessage} maxLength={300} placeholder="Mesaj (isteğe bağlı) — {name} {title} {url}" accessibilityLabel="Özel mesaj" />
        <Button
          label={busy === 'add' ? 'Ekleniyor…' : 'Ekle'}
          disabled={!!busy || full || !handle.trim() || !channelId || platformOff}
          onPress={() =>
            void act('add', async () => {
              if (!channelId) return;
              const a = await client.createStreamAlert(guildId, { platform, handle: handle.trim(), channelId, message: message.trim() || null });
              setData((d) => (d ? { ...d, alerts: [...d.alerts, a] } : d));
              setHandle('');
              setMessage('');
              return `${a.displayName} eklendi. Yeni ${platform === 'youtube' ? 'videolar ve yayınlar' : 'yayınlar'} #${chName(a.channelId)} kanalına düşecek.`;
            })
          }
        />
        <Muted>
          {data.alerts.length}/{data.max}
          {platform === 'twitch' && !data.twitchEnabled ? ' · Twitch henüz bu sunucuda açılmadı' : ''}
          {platform === 'kick' && !data.kickEnabled ? ' · Kick henüz bu sunucuda açılmadı' : ''}
        </Muted>
      </Card>
      <Msg msg={msg} />
      <View style={{ height: 10 }} />
      {data.alerts.length === 0 ? <Muted>Henüz yayıncı eklenmedi. Yeni yayın ve videolarda bot haber verir.</Muted> : null}
      {data.alerts.map((a) => (
        <View key={a.id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.surfaceHigh, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ backgroundColor: PLATFORM[a.platform].color, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 }}>
              <Text style={{ color: PLATFORM[a.platform].ink, fontSize: 11, fontWeight: '700' }}>{PLATFORM[a.platform].label}</Text>
            </View>
            <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>
              {a.displayName}
              {a.isLive ? <Text style={{ color: colors.danger, fontSize: 12 }}>{'  ● canlı'}</Text> : null}
            </Text>
          </View>
          <Text style={{ color: colors.textMuted, fontSize: 12 }} numberOfLines={2}>
            → #{chName(a.channelId)}
            {a.lastNotifiedAt ? ` · son bildirim ${new Date(a.lastNotifiedAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
            {a.lastError ? <Text style={{ color: colors.danger }}>{` · ${a.lastError}`}</Text> : null}
          </Text>
          <View style={{ flexDirection: 'row', gap: 16 }}>
            <Pressable
              disabled={!!busy}
              onPress={() =>
                void act(`t${a.id}`, async () => {
                  await client.testStreamAlert(guildId, a.id);
                  return `Deneme mesajı #${chName(a.channelId)} kanalına gönderildi.`;
                })
              }
            >
              <Text style={{ color: colors.primary, fontWeight: '600' }}>Dene</Text>
            </Pressable>
            <Pressable
              disabled={!!busy}
              onPress={() =>
                Alert.alert('Bildirimi kaldır', `${a.displayName} bildirimi kaldırılsın mı?`, [
                  { text: 'Vazgeç', style: 'cancel' },
                  {
                    text: 'Kaldır',
                    style: 'destructive',
                    onPress: () =>
                      void act(`d${a.id}`, async () => {
                        await client.deleteStreamAlert(guildId, a.id);
                        setData((d) => (d ? { ...d, alerts: d.alerts.filter((x) => x.id !== a.id) } : d));
                      }),
                  },
                ])
              }
            >
              <Text style={{ color: colors.danger, fontWeight: '600' }}>Kaldır</Text>
            </Pressable>
          </View>
        </View>
      ))}
      <Muted>Kanallar birkaç dakikada bir kontrol edilir. YouTube'da eklemeden önceki videolar bildirilmez.</Muted>
    </View>
  );
}
