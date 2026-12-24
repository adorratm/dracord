/**
 * Biri konuşurken izlenen yayının (oyun / film) sesini kıs, susunca geri aç.
 * Kazanç modül durumudur: pencere başına tek ses odası var, ses seviyesi uygulayan her yer aynı değeri okur.
 */
export const SHARE_DUCK_GAIN = 0.4;
/** Kelime aralarında yayın sesi inip çıkmasın (ms) */
export const SHARE_DUCK_HOLD_MS = 900;
const STEP_MS = 30;
const STEP = 0.1;

let gain = 1;

export function shareDuckGain(): number {
  return gain;
}

type DuckRoom = {
  remoteParticipants: Map<string, { identity: string; isSpeaking: boolean }>;
  localParticipant: { isSpeaking: boolean };
  on: (event: 'activeSpeakersChanged', cb: () => void) => unknown;
  off: (event: 'activeSpeakersChanged', cb: () => void) => unknown;
};

/** `apply` yayın ses seviyelerini yeniden uygular. `ignore`: konuşmacı sayılmayanlar (müzik botu). */
export function watchShareDucking(
  room: DuckRoom,
  apply: () => void,
  ignore: (identity: string) => boolean = () => false,
): () => void {
  let target = 1;
  let ramp: ReturnType<typeof setInterval> | null = null;
  let release: ReturnType<typeof setTimeout> | null = null;

  const stopRamp = () => {
    if (ramp) clearInterval(ramp);
    ramp = null;
  };
  const goTo = (next: number) => {
    target = next;
    if (ramp || gain === target) return;
    ramp = setInterval(() => {
      gain = gain < target ? Math.min(target, gain + STEP) : Math.max(target, gain - STEP);
      apply();
      if (gain === target) stopRamp();
    }, STEP_MS);
  };
  const onSpeakers = () => {
    // Ben konuşurken de: hoparlörden çalan yayın yankı engelleyiciyi tetikleyip mikrofonumu kısıyor
    const talking = room.localParticipant.isSpeaking || [...room.remoteParticipants.values()].some((p) => p.isSpeaking && !ignore(p.identity));
    if (talking) {
      if (release) clearTimeout(release);
      release = null;
      goTo(SHARE_DUCK_GAIN);
    } else if (!release && target !== 1) {
      release = setTimeout(() => {
        release = null;
        goTo(1);
      }, SHARE_DUCK_HOLD_MS);
    }
  };
  room.on('activeSpeakersChanged', onSpeakers);
  return () => {
    room.off('activeSpeakersChanged', onSpeakers);
    stopRamp();
    if (release) clearTimeout(release);
    gain = 1;
  };
}
