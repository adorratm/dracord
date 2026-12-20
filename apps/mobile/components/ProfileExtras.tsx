import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { DracordClient } from '@dracord/sdk';
import { AVATAR_DECORATIONS, PROFILE_EFFECTS, type MyBirthdayDto, type ProfileEffectId, type PublicUser } from '@dracord/types';
import { colors } from '@dracord/app-theme';
import { UserAvatar } from './UserAvatar';
import { ChoiceRow, Msg, Muted, SectionTitle, ToggleRow, errText, type FormMsg } from './form';

/** F1 — Ayarlar › Profil: avatar süsü + profil efekti (web `ProfileDecorPicker`) */
export function ProfileDecorPicker({ client, user, onSaved }: { client: DracordClient; user: PublicUser; onSaved: () => void }) {
  const [deco, setDeco] = useState<PublicUser['avatarDecoration']>(user.avatarDecoration ?? null);
  const [fx, setFx] = useState<PublicUser['profileEffect']>(user.profileEffect ?? null);
  const [msg, setMsg] = useState<FormMsg>(null);
  useEffect(() => {
    setDeco(user.avatarDecoration ?? null);
    setFx(user.profileEffect ?? null);
  }, [user.avatarDecoration, user.profileEffect]);

  const save = async (patch: { avatarDecoration?: PublicUser['avatarDecoration']; profileEffect?: PublicUser['profileEffect'] }) => {
    setMsg(null);
    try {
      await client.updateProfile(patch);
      onSaved();
      setMsg({ ok: true, text: 'Kaydedildi' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    }
  };

  return (
    <View>
      <SectionTitle hint="Süsler herkese görünür: üye listesinde, mesajlarda ve profil kartında. Ücretsiz.">Profil süsleri</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <DecoChip active={!deco} label="Yok" onPress={() => (setDeco(null), void save({ avatarDecoration: null }))}>
          <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: colors.textMuted, fontSize: 20 }}>⊘</Text>
          </View>
        </DecoChip>
        {AVATAR_DECORATIONS.map((d) => (
          <DecoChip key={d.id} active={deco === d.id} label={d.label} onPress={() => (setDeco(d.id), void save({ avatarDecoration: d.id }))}>
            <UserAvatar displayName={user.displayName} imageUrl={user.avatarUrl} size={40} statusRing={false} decoration={d.id} />
          </DecoChip>
        ))}
      </View>
      <Muted>Profil efekti (profil kartının arka planında)</Muted>
      <View style={{ height: 6 }} />
      <ChoiceRow
        options={[{ value: null as ProfileEffectId | null, label: 'Yok' }, ...PROFILE_EFFECTS.map((e) => ({ value: e.id as ProfileEffectId | null, label: e.label }))]}
        value={fx ?? null}
        onChange={(v) => {
          setFx(v);
          void save({ profileEffect: v });
        }}
      />
      <Msg msg={msg} />
    </View>
  );
}

function DecoChip({ active, label, onPress, children }: { active: boolean; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      style={{
        width: 72,
        alignItems: 'center',
        gap: 4,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: active ? colors.primary : 'transparent',
        backgroundColor: colors.surfaceHigh,
      }}
    >
      {children}
      <Text style={{ color: colors.textMuted, fontSize: 11 }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** B7 — doğum günüm (yalnız gün + ay) ve sunucularımda kutlansın mı (web `MyBirthdaySettings`) */
export function MyBirthdaySettings({ client }: { client: DracordClient }) {
  const [val, setVal] = useState<MyBirthdayDto | null>(null);
  const [msg, setMsg] = useState<FormMsg>(null);
  useEffect(() => {
    void client
      .getMyBirthday()
      .then(setVal)
      .catch(() => setVal({ birthday: null, share: false }));
  }, [client]);
  if (!val) return null;
  const [mm, dd] = val.birthday ? val.birthday.split('-').map(Number) : [0, 0];
  const save = async (next: MyBirthdayDto) => {
    setMsg(null);
    try {
      setVal(await client.setMyBirthday(next));
      setMsg({ ok: true, text: 'Kaydedildi' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'Kaydedilemedi') });
    }
  };
  const pick = (m: number, d: number) => {
    if (!m || !d) return void save({ birthday: null, share: false });
    const day = Math.min(d, DAYS_IN[m - 1]!);
    void save({ birthday: `${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`, share: val.share });
  };
  return (
    <View>
      <SectionTitle hint="Yalnız gün ve ay tutulur. Açarsan, doğum günü kutlaması açık sunucularında o gün kutlanırsın.">Doğum günü</SectionTitle>
      <Muted>Ay</Muted>
      <ChoiceRow options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} value={mm || 0} onChange={(m) => pick(m, dd || 1)} />
      <Muted>Gün</Muted>
      <ChoiceRow
        options={Array.from({ length: mm ? DAYS_IN[mm - 1]! : 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
        value={dd || 0}
        onChange={(d) => pick(mm || 1, d)}
      />
      {val.birthday ? (
        <Pressable onPress={() => void save({ birthday: null, share: false })} style={{ marginTop: 6 }}>
          <Text style={{ color: colors.danger }}>Doğum gününü kaldır</Text>
        </Pressable>
      ) : null}
      <ToggleRow label="Sunucularımda kutlansın" value={val.share} disabled={!val.birthday} onChange={(v) => void save({ ...val, share: v })} />
      <Msg msg={msg} />
    </View>
  );
}
