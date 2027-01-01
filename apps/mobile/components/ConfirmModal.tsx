import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { colors } from '@dracord/app-theme';
import { inputStyle } from '../lib/ui';

export type ConfirmRequest = {
  title: string;
  message?: string;
  cancelLabel?: string;
  confirmLabel?: string;
  /** true → kırmızı onay */
  destructive?: boolean;
  /** Yalnızca Tamam */
  notice?: boolean;
  /** Metin kutusu; onayda `onSubmit` beklenir, hata pencerede gösterilir */
  input?: {
    placeholder: string;
    secure?: boolean;
    /** Kutu boşken onay kapalı */
    required?: boolean;
    /** Onay için bu kelime yazılmalı */
    mustEqual?: string;
    onSubmit: (text: string) => Promise<unknown>;
  };
};

/** SİL / sil / SIL aynı sayılsın */
const foldTr = (s: string) => s.replace(/[İIı]/g, 'i').toLowerCase();

type ActiveConfirm = ConfirmRequest & {
  resolve: (ok: boolean) => void;
};

let pending: ActiveConfirm | null = null;
let notify: ((c: ActiveConfirm | null) => void) | null = null;

/** Promise tabanlı onay — Android Alert yerine uygulama stili */
export function confirmDialog(req: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    pending?.resolve(false);
    pending = { ...req, resolve };
    // iOS kapanmakta olan bir pencerenin üstüne yenisini açmaz; önce o kapansın
    setTimeout(() => notify?.(pending), Platform.OS === 'ios' ? 350 : 0);
  });
}

export function noticeDialog(title: string, message?: string): Promise<void> {
  return confirmDialog({
    title,
    message,
    notice: true,
    confirmLabel: 'Tamam',
  }).then(() => undefined);
}

/** App kökünde bir kez mount et */
export function ConfirmModalHost() {
  const [active, setActive] = useState<ActiveConfirm | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText('');
    setBusy(false);
    setError(null);
  }, [active]);

  useEffect(() => {
    notify = setActive;
    if (pending) setActive(pending);
    return () => {
      if (notify === setActive) notify = null;
    };
  }, []);

  if (!active) return null;

  const close = (ok: boolean) => {
    active.resolve(ok);
    pending = null;
    setActive(null);
  };

  const input = active.input;
  const trimmed = text.trim();
  const ready =
    !busy &&
    (!input?.required || Boolean(trimmed)) &&
    (!input?.mustEqual || foldTr(trimmed) === foldTr(input.mustEqual));

  const confirm = () => {
    if (!ready) return;
    if (!input) {
      close(true);
      return;
    }
    setBusy(true);
    setError(null);
    input
      .onSubmit(trimmed)
      .then(() => close(true))
      .catch((e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : 'İşlem yapılamadı');
      });
  };

  return (
    <Modal visible animationType="fade" transparent onRequestClose={() => close(false)}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <Pressable
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          justifyContent: 'center',
          padding: 28,
        }}
        onPress={() => close(false)}
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{
            backgroundColor: colors.surface,
            borderRadius: 16,
            padding: 20,
            borderWidth: 1,
            borderColor: colors.surfaceHigh,
            gap: 12,
          }}
        >
          <Text style={{ color: colors.text, fontWeight: '800', fontSize: 17 }}>
            {active.title}
          </Text>
          {active.message ? (
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>
              {active.message}
            </Text>
          ) : null}
          {input ? (
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={input.placeholder}
              placeholderTextColor={colors.textMuted}
              secureTextEntry={input.secure}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              maxLength={300}
              onSubmitEditing={confirm}
              style={inputStyle}
            />
          ) : null}
          {error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            {!active.notice ? (
              <Pressable
                onPress={() => close(false)}
                style={{
                  flex: 1,
                  height: 44,
                  borderRadius: 12,
                  backgroundColor: colors.surfaceHigh,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: colors.text, fontWeight: '700' }}>
                  {active.cancelLabel ?? 'İptal'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={confirm}
              disabled={!ready}
              style={{
                flex: 1,
                opacity: ready ? 1 : 0.5,
                height: 44,
                borderRadius: 12,
                backgroundColor: active.destructive ? colors.danger : colors.primary,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                style={{
                  color: active.destructive ? '#fff' : colors.primaryOn,
                  fontWeight: '700',
                }}
              >
                {busy ? '…' : (active.confirmLabel ?? (active.notice ? 'Tamam' : 'Onayla'))}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
