import { useEffect, useState } from 'react';
import { Modal } from './Modal';

export type PlatformAdminAction =
  | { kind: 'ban-user' | 'delete-user'; id: string; name: string }
  | { kind: 'close-guild' | 'delete-guild'; id: string; name: string };

export interface PlatformAdminClient {
  adminBanUser: (userId: string, reason?: string) => Promise<unknown>;
  adminDeleteUser: (userId: string) => Promise<unknown>;
  adminCloseGuild: (guildId: string, reason?: string) => Promise<unknown>;
  adminDeleteGuild: (guildId: string) => Promise<unknown>;
}

const COPY = {
  'ban-user': {
    title: 'Dracord’dan yasakla',
    text: 'Web, masaüstü ve mobildeki oturumları hemen kapanır ve yeniden giriş yapamaz. Yasağı yönetim panelinden kaldırabilirsin.',
    button: 'Yasakla',
  },
  'delete-user': {
    title: 'Hesabı kalıcı sil',
    text: 'Hesap, mesajları ve üyelikleri geri getirilemez. Sahip olduğu sunucular sana devredilir. Kişi aynı e-postayla yeni hesap açabilir; gelmesini istemiyorsan silmek yerine yasakla.',
    button: 'Kalıcı sil',
  },
  'close-guild': {
    title: 'Sunucuyu kapat',
    text: 'Sahibi dahil kimse erişemez, içerideki herkes çıkarılır. Hiçbir şey silinmez; yönetim panelinden yeniden açabilirsin.',
    button: 'Kapat',
  },
  'delete-guild': {
    title: 'Sunucuyu kalıcı sil',
    text: 'Bütün kanallar ve mesajlar geri getirilemeyecek şekilde silinir. Geri açma ihtimalin varsa silmek yerine kapat.',
    button: 'Kalıcı sil',
  },
} as const;

const isDelete = (a: PlatformAdminAction) => a.kind === 'delete-user' || a.kind === 'delete-guild';

function runAction(client: PlatformAdminClient, a: PlatformAdminAction, reason: string): Promise<unknown> {
  if (a.kind === 'ban-user') return client.adminBanUser(a.id, reason);
  if (a.kind === 'delete-user') return client.adminDeleteUser(a.id);
  if (a.kind === 'close-guild') return client.adminCloseGuild(a.id, reason);
  return client.adminDeleteGuild(a.id);
}

/** Yalnız platform yöneticisi: kullanıcı yasakla / sil, sunucu kapat / sil */
export function PlatformAdminDialog({
  client,
  action,
  onClose,
  onDone,
}: {
  client: PlatformAdminClient;
  action: PlatformAdminAction | null;
  onClose: () => void;
  onDone: (action: PlatformAdminAction) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText('');
    setError(null);
    setBusy(false);
  }, [action]);

  if (!action) return null;
  const copy = COPY[action.kind];
  const needsTyping = isDelete(action);
  const confirmed = !needsTyping || text.trim().replace(/[İIı]/g, 'i').toLowerCase() === 'sil';

  const submit = () => {
    if (!confirmed || busy) return;
    setBusy(true);
    setError(null);
    runAction(client, action, text.trim())
      .then(() => onDone(action))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'İşlem yapılamadı'))
      .finally(() => setBusy(false));
  };

  return (
    <Modal open title={copy.title} onClose={onClose}>
      <p className="font-headline-md text-on-surface break-words">{action.name}</p>
      <p className="mt-2 font-body-sm text-on-surface-variant">{copy.text}</p>
      <input
        aria-label={needsTyping ? 'Onay için SİL yaz' : 'Neden'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={300}
        placeholder={needsTyping ? 'Onaylamak için SİL yaz' : 'Neden (isteğe bağlı)'}
        className="mt-3 h-10 w-full rounded-lg bg-surface-container-highest px-3 text-on-surface outline-none"
      />
      {error ? (
        <p role="alert" className="mt-2 font-body-sm text-error">
          {error}
        </p>
      ) : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="h-10 rounded-lg px-4 text-on-surface-variant hover:bg-surface-container">
          Vazgeç
        </button>
        <button
          type="button"
          disabled={!confirmed || busy}
          onClick={submit}
          className="h-10 rounded-lg bg-error px-4 font-bold text-on-error disabled:opacity-50"
        >
          {busy ? 'İşleniyor…' : copy.button}
        </button>
      </div>
    </Modal>
  );
}
