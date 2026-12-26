/**
 * Telefonda bildirim, gelen arama ya da başka uygulama kamerayı durdurabiliyor; LiveKit bunu fark
 * etmiyor ve karşı taraf donuk/siyah görüntü görüyor. Kare sayacına bakıp ne yapılacağına karar verir.
 */
export type CameraAction = 'none' | 'enable' | 'restart';

export interface CameraSample {
  /** Kullanıcı kamerasını açık istiyor */
  wanted: boolean;
  /** LiveKit yayını açık (sessize alınmamış) */
  enabled: boolean;
  /** Kameradan çıkan toplam kare; ölçülemediyse null */
  frames: number | null;
}

export interface CameraHealth {
  lastFrames: number | null;
  /** Arka arkaya sorunlu ölçüm sayısı */
  bad: number;
}

export const INITIAL_CAMERA_HEALTH: CameraHealth = { lastFrames: null, bad: 0 };

/** Aç/kapa ve kamera çevirme sırasındaki kısa boşlukları sorun sayma */
const BAD_SAMPLES_BEFORE_ACTION = 2;

export function nextCameraHealth(
  prev: CameraHealth,
  sample: CameraSample,
): { health: CameraHealth; action: CameraAction } {
  if (!sample.wanted) return { health: INITIAL_CAMERA_HEALTH, action: 'none' };
  const stalled = sample.frames !== null && prev.lastFrames !== null && sample.frames === prev.lastFrames;
  if (sample.enabled && !stalled) {
    return { health: { lastFrames: sample.frames, bad: 0 }, action: 'none' };
  }
  const bad = prev.bad + 1;
  if (bad < BAD_SAMPLES_BEFORE_ACTION) {
    return { health: { lastFrames: sample.frames, bad }, action: 'none' };
  }
  return { health: INITIAL_CAMERA_HEALTH, action: sample.enabled ? 'restart' : 'enable' };
}
