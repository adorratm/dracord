import { useEffect, useId } from 'react';

/** `active` iken ekran kendiliğinden kilitlenmez (kilit kamerayı da kapatır) */
export function useKeepScreenOn(active: boolean): void {
  const tag = `dracord-${useId()}`;
  useEffect(() => {
    if (!active) return;
    // Native parça eksikse uygulama çökmesin diye geç yükle
    const mod = import('expo-keep-awake').catch(() => null);
    const warn = (err: unknown) => console.warn('[screen] ekran açık tutulamadı', err);
    void mod.then((m) => m?.activateKeepAwakeAsync(tag)).catch(warn);
    return () => {
      void mod.then((m) => m?.deactivateKeepAwake(tag)).catch(warn);
    };
  }, [active, tag]);
}
