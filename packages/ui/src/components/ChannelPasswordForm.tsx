import { useState, type FormEvent } from 'react';
import type { ChannelSummary } from '@dracord/types';
import { cn } from '../lib/cn';

/** Şifreli kanal girişi: kanal yerine gösterilen ekran ya da pencere içi form */
export function ChannelPasswordForm({
  channel,
  onUnlock,
  className,
}: {
  channel: Pick<ChannelSummary, 'id' | 'name'>;
  onUnlock: (password: string) => Promise<unknown>;
  className?: string;
}) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true);
    setError(null);
    onUnlock(password.trim())
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Kanal açılamadı'))
      .finally(() => setBusy(false));
  };

  return (
    <form
      onSubmit={submit}
      className={cn('mx-auto flex w-full max-w-sm flex-col items-center justify-center gap-3 p-6 text-center', className)}
    >
      <span className="material-symbols-outlined text-[40px] text-primary-container" aria-hidden>
        lock
      </span>
      <h2 className="font-headline-md text-headline-md text-on-surface break-words">{channel.name}</h2>
      <p className="font-body-sm text-on-surface-variant">
        Bu kanal şifreli. Şifreyi bir kez gir, bir daha sorulmaz.
      </p>
      <input
        type="password"
        aria-label="Kanal şifresi"
        autoComplete="off"
        autoFocus
        maxLength={64}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Şifre"
        className="h-10 w-full rounded-lg bg-surface-container-highest px-3 text-on-surface outline-none"
      />
      {error ? (
        <p role="alert" className="font-body-sm text-error">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy || !password.trim()}
        className="h-10 w-full rounded-lg bg-primary-container font-bold text-on-primary-container disabled:opacity-50"
      >
        {busy ? 'Açılıyor…' : 'Gir'}
      </button>
    </form>
  );
}
