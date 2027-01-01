import { useState } from 'react';
import { closeGuild, deleteGuild, openGuild, type PlatformAdminGuildDetail } from '@/lib/api';

/** Sunucuyu kapat / yeniden aç / kalıcı sil */
export function GuildAccessSection({
  guild,
  busy,
  run,
  onDeleted,
}: {
  guild: PlatformAdminGuildDetail;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  onDeleted: () => void;
}) {
  const [reason, setReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  const close = () => {
    if (!window.confirm(`${guild.name} kapatılsın mı? Sahibi dahil kimse erişemez, içeridekiler çıkarılır.`)) return;
    void run(async () => {
      await closeGuild(guild.id, reason.trim());
      setReason('');
    });
  };

  const remove = async () => {
    const typed = window.prompt(
      `${guild.name} bütün kanalları ve mesajlarıyla kalıcı silinecek, geri alınamaz. Onaylamak için sunucunun adını yaz:`,
    );
    if (typed?.trim() !== guild.name.trim()) return;
    setDeleting(true);
    try {
      await deleteGuild(guild.id);
      onDeleted();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Sunucu silinemedi');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-dracula-red/50 p-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-dracula-comment">Erişim</h3>
      {guild.closedAt ? (
        <>
          <p className="text-sm text-dracula-fg">
            {new Date(guild.closedAt).toLocaleString('tr-TR')} tarihinde kapatıldı.
            {guild.closedReason ? ` Neden: ${guild.closedReason}` : ''} Kimse erişemez; veriler duruyor.
          </p>
          <button
            type="button"
            disabled={busy || deleting}
            className="rounded border border-dracula-green px-3 py-1.5 text-sm text-dracula-green hover:bg-dracula-green/10 disabled:opacity-50"
            onClick={() => void run(async () => { await openGuild(guild.id); })}
          >
            Sunucuyu aç
          </button>
        </>
      ) : (
        <>
          <label className="block space-y-1 text-sm">
            <span className="text-dracula-comment">Kapatma nedeni (üyelere gösterilir, isteğe bağlı)</span>
            <input
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
              className="h-9 w-full rounded border border-dracula-current bg-dracula-bg px-2 text-dracula-fg"
            />
          </label>
          <button
            type="button"
            disabled={busy || deleting}
            className="rounded border border-dracula-orange px-3 py-1.5 text-sm text-dracula-orange hover:bg-dracula-orange/10 disabled:opacity-50"
            onClick={close}
          >
            Sunucuyu kapat
          </button>
        </>
      )}
      <button
        type="button"
        disabled={busy || deleting}
        className="ml-2 rounded border border-dracula-red px-3 py-1.5 text-sm text-dracula-red hover:bg-dracula-red/10 disabled:opacity-50"
        onClick={() => void remove()}
      >
        Kalıcı sil
      </button>
    </section>
  );
}
