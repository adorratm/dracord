import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const REFRESH_MS = 60_000;

/**
 * Arkadaş kimlikleri: "Arkadaşlık isteği gönder" yalnızca arkadaş olmayanlarda görünsün.
 * `refreshKey` değişince (ör. profil açılınca) liste tazelenir.
 */
export function useFriendIds(
  client: { getFriends: () => Promise<Array<{ id: string }>> },
  userId: string | undefined,
  refreshKey?: string | null,
): [Set<string>, Dispatch<SetStateAction<Set<string>>>] {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!userId) {
      setIds(new Set());
      return;
    }
    let cancelled = false;
    const load = () =>
      void client
        .getFriends()
        .then((list) => {
          if (!cancelled) setIds(new Set(list.map((f) => f.id)));
        })
        .catch(() => undefined);
    load();
    const t = window.setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [client, userId, refreshKey]);
  return [ids, setIds];
}
