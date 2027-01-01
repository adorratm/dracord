import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { colors } from '@dracord/app-theme';
import { useAuth } from '../../lib/auth';
import { Draco } from '../../components/Draco';

export default function LoginScreen() {
  const { user, restoring, loginGoogle, loginApple, loginPasskey, loginPassword } = useAuth();
  const [pwOpen, setPwOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Redirect href="/(app)/guilds" />;

  return (
    <View
      style={{
        flex: 1,
        padding: 24,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: colors.bg,
      }}
    >
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: '45%',
          backgroundColor: '#2d1b4e',
          opacity: 0.55,
        }}
      />
      <Draco size={168} />
      <View style={{ flexDirection: 'row', marginTop: 12 }}>
        <Text style={{ color: colors.primary, fontSize: 34, fontWeight: '900', letterSpacing: 3 }}>
          DR
        </Text>
        <Text style={{ color: colors.success, fontSize: 34, fontWeight: '900', letterSpacing: 3 }}>
          ACO
        </Text>
        <Text style={{ color: colors.primary, fontSize: 34, fontWeight: '900', letterSpacing: 3 }}>
          RD
        </Text>
      </View>
      <Text
        style={{
          color: colors.textMuted,
          textAlign: 'center',
          marginTop: 8,
          marginBottom: 28,
          maxWidth: 300,
          lineHeight: 20,
        }}
      >
        Dracula temalı topluluk sohbeti. Google ile gir, sunucularına katıl.
      </Text>

      {restoring && !error ? (
        <Text style={{ color: colors.textMuted, marginBottom: 12, textAlign: 'center' }}>
          Sunucuya ulaşılamıyor. Oturumun duruyor, bağlantı gelince kendiliğinden açılacak.
        </Text>
      ) : null}

      {error ? (
        <Text style={{ color: colors.danger, marginBottom: 12, textAlign: 'center' }}>
          {error}
        </Text>
      ) : null}

      <Pressable
        disabled={busy}
        onPress={() => {
          setBusy(true);
          setError(null);
          void loginGoogle()
            .then(() => router.replace('/(app)/guilds'))
            .catch((e) => setError(e instanceof Error ? e.message : 'Giriş başarısız'))
            .finally(() => setBusy(false));
        }}
        style={{
          width: '100%',
          maxWidth: 360,
          height: 52,
          borderRadius: 14,
          backgroundColor: colors.surfaceHigh,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.6 : 1,
          borderWidth: 1,
          borderColor: 'rgba(189,147,249,0.35)',
        }}
      >
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>
          {busy ? 'Google açılıyor…' : 'Google ile giriş yap'}
        </Text>
      </Pressable>

      <Pressable
        disabled={busy}
        accessibilityRole="button"
        onPress={() => {
          setBusy(true);
          setError(null);
          void loginPasskey()
            .then(() => router.replace('/(app)/guilds'))
            .catch((e) => setError(e instanceof Error ? e.message : 'Giriş başarısız'))
            .finally(() => setBusy(false));
        }}
        style={{
          width: '100%',
          maxWidth: 360,
          height: 48,
          marginTop: 10,
          borderRadius: 14,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.6 : 1,
          borderWidth: 1,
          borderColor: 'rgba(189,147,249,0.35)',
        }}
      >
        <Text style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>Passkey ile giriş</Text>
      </Pressable>

      <Pressable
        disabled={busy}
        onPress={() => {
          setBusy(true);
          setError(null);
          void loginApple()
            .then(() => router.replace('/(app)/guilds'))
            .catch((e) => setError(e instanceof Error ? e.message : 'Apple girişi başarısız'))
            .finally(() => setBusy(false));
        }}
        style={{
          width: '100%',
          maxWidth: 360,
          height: 52,
          borderRadius: 14,
          marginTop: 10,
          backgroundColor: '#f8f8f2',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Text style={{ color: '#282a36', fontWeight: '700', fontSize: 16 }}>
          Apple ile giriş yap
        </Text>
      </Pressable>

      {pwOpen ? (
        <View style={{ width: '100%', maxWidth: 360, marginTop: 14, gap: 8 }}>
          <Text style={{ color: colors.textMuted, fontSize: 12, textAlign: 'center' }}>
            Yalnızca mağaza inceleme hesabı içindir. Gmail şifren burada çalışmaz; kendi hesabın için
            yukarıdaki Google, Apple ya da passkey düğmesini kullan.
          </Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="E-posta"
            placeholderTextColor={colors.outline}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            accessibilityLabel="E-posta"
            style={{ height: 46, borderRadius: 12, paddingHorizontal: 12, backgroundColor: colors.surfaceHigh, color: colors.text }}
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Şifre"
            placeholderTextColor={colors.outline}
            secureTextEntry
            textContentType="password"
            autoComplete="password"
            accessibilityLabel="Şifre"
            style={{ height: 46, borderRadius: 12, paddingHorizontal: 12, backgroundColor: colors.surfaceHigh, color: colors.text }}
          />
          <Pressable
            disabled={busy || !email.trim() || !password}
            onPress={() => {
              setBusy(true);
              setError(null);
              void loginPassword(email, password)
                .then(() => router.replace('/(app)/guilds'))
                .catch((e) => setError(e instanceof Error ? e.message : 'Giriş başarısız'))
                .finally(() => setBusy(false));
            }}
            style={{
              height: 48,
              borderRadius: 14,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.primary,
              opacity: busy || !email.trim() || !password ? 0.5 : 1,
            }}
          >
            <Text style={{ color: colors.primaryOn, fontWeight: '700', fontSize: 15 }}>Giriş yap</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable onPress={() => setPwOpen(true)} style={{ marginTop: 14, padding: 6 }} accessibilityRole="button">
          <Text style={{ color: colors.outline, fontSize: 11 }}>
            Mağaza inceleme ekibi: E-posta ve şifre ile giriş
          </Text>
        </Pressable>
      )}

      <Text
        style={{
          color: colors.outline,
          fontSize: 12,
          textAlign: 'center',
          marginTop: 20,
          maxWidth: 280,
        }}
      >
        Devam ederek Hizmet Şartları ve Gizlilik Politikası’nı kabul etmiş olursun.
      </Text>
    </View>
  );
}
