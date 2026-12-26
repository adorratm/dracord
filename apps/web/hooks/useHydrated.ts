import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/**
 * Bu bileşen sunucudan gelen HTML'e bağlanırken false, sonrasında true. Sayfa parça parça
 * bağlanır; geç bağlanan parça tarayıcıdaki oturumu ilk çizimde görürse React #418 verir.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
