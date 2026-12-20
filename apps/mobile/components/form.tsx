import type { ReactNode } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors } from '@dracord/app-theme';
import { inputStyle, primaryBtn, primaryBtnText } from '../lib/ui';

/** Ortak küçük form parçaları — web `@dracord/ui` ayar bileşenlerinin native karşılıkları */

export type FormMsg = { ok: boolean; text: string } | null;

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <View style={{ marginTop: 18, marginBottom: 8, gap: 2 }}>
      <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{children}</Text>
      {hint ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{hint}</Text> : null}
    </View>
  );
}

export function Muted({ children, danger }: { children: ReactNode; danger?: boolean }) {
  return <Text style={{ color: danger ? colors.danger : colors.textMuted, fontSize: 12, marginTop: 4 }}>{children}</Text>;
}

export function Msg({ msg }: { msg: FormMsg }) {
  if (!msg) return null;
  return <Text style={{ color: msg.ok ? colors.success : colors.danger, marginTop: 6 }}>{msg.text}</Text>;
}

export function ToggleRow({
  label,
  desc,
  value,
  onChange,
  disabled,
}: {
  label: string;
  desc?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontWeight: '600' }}>{label}</Text>
        {desc ? <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{desc}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: colors.surfaceHigh }}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  danger,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  danger?: boolean;
}) {
  const on = selected ? (danger ? colors.danger : colors.primary) : colors.surfaceHigh;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: on }}
    >
      <Text style={{ color: selected ? colors.primaryOn : colors.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

/** Seçeneklerden biri (web `<select>` yerine yatay kayan çipler) */
export function ChoiceRow<T extends string | number | null>({
  options,
  value,
  onChange,
  wrap,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  wrap?: boolean;
}) {
  const chips = options.map((o) => (
    <Chip key={String(o.value)} label={o.label} selected={o.value === value} onPress={() => onChange(o.value)} />
  ));
  if (wrap) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
      {chips}
    </ScrollView>
  );
}

/** Çoklu seçim (kanal/rol listeleri) */
export function MultiChips({
  items,
  selected,
  onToggle,
  prefix = '',
  danger,
}: {
  items: Array<{ id: string; name: string }>;
  selected: string[];
  onToggle: (id: string) => void;
  prefix?: string;
  danger?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {items.map((i) => (
        <Chip key={i.id} label={`${prefix}${i.name}`} selected={selected.includes(i.id)} danger={danger} onPress={() => onToggle(i.id)} />
      ))}
    </View>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  const { label, style, multiline, ...rest } = props;
  return (
    <View style={{ gap: 4, marginBottom: 8 }}>
      {label ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        style={[inputStyle, multiline ? { height: undefined, minHeight: 80, paddingTop: 10, textAlignVertical: 'top' } : null, style]}
        {...rest}
      />
    </View>
  );
}

/** Sayı alanı, sınırlar içinde tutulur */
export function NumField({
  label,
  value,
  min,
  max,
  onChange,
  suffix,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ color: colors.text, flex: 1 }}>{label}</Text>
      <TextInput
        editable={!disabled}
        keyboardType="number-pad"
        value={String(value)}
        onChangeText={(t) => onChange(Math.min(max, Math.max(min, Number(t.replace(/\D/g, '')) || 0)))}
        style={[inputStyle, { width: 76, height: 38, textAlign: 'right' }]}
        accessibilityLabel={label}
      />
      {suffix ? <Text style={{ color: colors.textMuted, width: 24 }}>{suffix}</Text> : null}
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  secondary,
  danger,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  danger?: boolean;
}) {
  const bg = danger ? colors.danger : secondary ? colors.surfaceHigh : colors.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[primaryBtn, { backgroundColor: bg, opacity: disabled ? 0.5 : 1 }]}
    >
      <Text style={[primaryBtnText, secondary ? { color: colors.text } : null]}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={{ backgroundColor: colors.surfaceHigh, borderRadius: 12, padding: 12, gap: 6 }}>{children}</View>;
}

export const errText = (e: unknown, fallback = 'İşlem başarısız') => (e instanceof Error ? e.message : fallback);
