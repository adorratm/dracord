import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, TextInput } from 'react-native';
import { colors } from '@dracord/app-theme';
import { inputStyle, primaryBtn, primaryBtnText } from '../lib/ui';
import { Icon } from './Icon';

/** Şifresi girilmemiş kanalın yerine gösterilen ekran */
export function ChannelPasswordView({
  name,
  onUnlock,
}: {
  name: string;
  onUnlock: (password: string) => Promise<void>;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !busy && Boolean(password.trim());

  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    onUnlock(password.trim()).catch((e: unknown) => {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Kanal açılamadı');
    });
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, justifyContent: 'center', padding: 28, gap: 12 }}
    >
      <Icon name="lock" size={40} color={colors.primary} />
      <Text style={{ color: colors.text, fontWeight: '800', fontSize: 18, textAlign: 'center' }}>{name}</Text>
      <Text style={{ color: colors.textMuted, textAlign: 'center' }}>
        Bu kanal şifreli. Şifreyi bir kez gir, bir daha sorulmaz.
      </Text>
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder="Şifre"
        placeholderTextColor={colors.textMuted}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={64}
        onSubmitEditing={submit}
        accessibilityLabel="Kanal şifresi"
        style={inputStyle}
      />
      {error ? <Text style={{ color: colors.danger, textAlign: 'center' }}>{error}</Text> : null}
      <Pressable onPress={submit} disabled={!ready} style={[primaryBtn, { opacity: ready ? 1 : 0.5 }]}>
        <Text style={primaryBtnText}>{busy ? 'Açılıyor…' : 'Gir'}</Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}
