/**
 * Ekran paylaşımı codec seçimi (A/B denemesi). auto = LiveKit varsayılanı (VP8 simulcast).
 * H.264 çoğu GPU'da donanımla kodlanır (düşük işlemci); VP9/AV1 SVC aynı bit hızında daha net,
 * desteklemeyen izleyiciler için VP8 yedek akış yayınlanır.
 */
export type ShareCodec = 'auto' | 'h264' | 'vp9' | 'av1';
export const SHARE_CODECS: Array<{ id: ShareCodec; label: string; hint: string }> = [
  { id: 'auto', label: 'Otomatik (VP8)', hint: 'En uyumlu' },
  { id: 'h264', label: 'H.264', hint: 'Donanım kodlama, düşük işlemci' },
  { id: 'vp9', label: 'VP9 (SVC)', hint: 'Daha net metin, daha çok işlemci' },
  { id: 'av1', label: 'AV1 (SVC)', hint: 'En verimli; yeni ekran kartı ister' },
];
const KEY = 'dracord.share-codec';

export function loadShareCodec(): ShareCodec {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'h264' || v === 'vp9' || v === 'av1' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveShareCodec(c: ShareCodec) {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* ignore */
  }
}

/** Bu tarayıcı codec'i gönderebiliyor mu */
export function canSendCodec(c: ShareCodec): boolean {
  if (c === 'auto') return true;
  try {
    const caps = typeof RTCRtpSender !== 'undefined' ? RTCRtpSender.getCapabilities?.('video') : null;
    if (!caps) return false;
    return caps.codecs.some((x) => x.mimeType.toLowerCase() === `video/${c}`);
  } catch {
    return false;
  }
}

/** setScreenShareEnabled yayın seçeneklerine eklenecek alanlar */
export function shareCodecPublishOptions(c: ShareCodec = loadShareCodec()): { videoCodec?: 'h264' | 'vp9' | 'av1'; backupCodec?: boolean } {
  if (c === 'auto' || !canSendCodec(c)) return {};
  if (c === 'h264') return { videoCodec: 'h264' };
  return { videoCodec: c, backupCodec: true };
}

const SHARE_FALLBACK_CAPS: ShareCap[] = [
  { width: 2560, height: 1440, frameRate: 60, maxBitrate: 10_000_000 },
  { width: 1920, height: 1080, frameRate: 60, maxBitrate: 8_000_000 },
];

export type ShareCap = { width: number; height: number; frameRate: number; maxBitrate: number };

/**
 * WebRTC encodingInfo içerik tipleri. H.264'te profile-level-id verilmezse varsayılan
 * Level 3.1 (en fazla 720p30) kabul edilir → 1080p60 / 1440p "desteklenmiyor" çıkar ve
 * kontrol yanlış sonuç verir. Yüksek seviye (5.2) sorulur; iki yaygın profil denenir.
 */
const ENCODE_TYPES: Record<'h264' | 'vp9' | 'av1', string[]> = {
  h264: ['video/H264;profile-level-id=42e034;packetization-mode=1', 'video/H264;profile-level-id=640034;packetization-mode=1'],
  vp9: ['video/VP9'],
  av1: ['video/AV1'],
};

export type EncodeProbe = { contentType: string; supported: boolean; smooth: boolean; powerEfficient: boolean } | { contentType: string; error: string };

/** Ham encodingInfo sonuçları (ayarlar ekranındaki donanım testi için) */
export async function probeEncode(codec: 'h264' | 'vp9' | 'av1', cap: ShareCap, scalabilityMode?: string): Promise<EncodeProbe[]> {
  const mc = typeof navigator !== 'undefined' ? navigator.mediaCapabilities : undefined;
  if (!mc?.encodingInfo) return [];
  const out: EncodeProbe[] = [];
  for (const contentType of ENCODE_TYPES[codec]) {
    try {
      const info = await mc.encodingInfo({
        type: 'webrtc',
        video: {
          contentType,
          width: cap.width,
          height: cap.height,
          bitrate: cap.maxBitrate,
          framerate: cap.frameRate,
          ...(scalabilityMode ? { scalabilityMode } : {}),
        },
      } as MediaEncodingConfiguration);
      out.push({ contentType, supported: info.supported, smooth: info.smooth, powerEfficient: info.powerEfficient });
    } catch (e) {
      out.push({ contentType, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** Kodlayıcı donanımda mı (GPU)? Sorgulanamıyorsa null = bilinmiyor */
async function hardwareEncode(codec: 'h264' | 'vp9' | 'av1', cap: ShareCap, scalabilityMode?: string): Promise<boolean | null> {
  const probes = (await probeEncode(codec, cap, scalabilityMode)).filter((p): p is Extract<EncodeProbe, { supported: boolean }> => 'supported' in p);
  if (!probes.length) return null;
  return probes.some((p) => p.supported && p.powerEfficient);
}

export type ResolvedShareCodec = {
  options: { videoCodec?: 'h264' | 'vp9' | 'av1'; backupCodec?: boolean; scalabilityMode?: 'L1T1' | 'L1T3'; simulcast?: boolean };
  /** ekran kartı bu çözünürlükte kodlayabildiği için yakalama çözünürlüğü düşürüldü */
  capture?: ShareCap;
  /** gerçekte kullanılan codec */
  used: ShareCodec;
  /** kullanıcıya gösterilecek not (seçilen codec yerine başka biri kullanıldıysa) */
  note?: string;
};

/**
 * Seçilen codec'i paylaşım başlamadan doğrula.
 * VP9/AV1 GPU'da kodlanamıyorsa yazılımla (işlemci) kodlanır: yüksek çözünürlükte 5-6 fps ve
 * bulanık görüntü. O durumda donanımlı H.264'e düş. Donanım kodlayıcılar uzamsal SVC
 * (L3T3) desteklemez — istenirse Chromium yine yazılıma döner — bu yüzden L1T3 (yalnız zamansal).
 */
export async function resolveShareCodec(cap: ShareCap, choice: ShareCodec = loadShareCodec()): Promise<ResolvedShareCodec> {
  if (choice === 'auto' || !canSendCodec(choice)) return { options: {}, used: 'auto' };
  if (choice === 'h264') return { options: { videoCodec: 'h264' }, used: 'h264' };
  // Önce zamansal katmanlı (L1T3), sonra tek katman. RTX 4070 Super + Chromium 152 ölçümü:
  // AV1 tek katman EKRAN KARTINDA, AV1 L1T3 işlemcide. Tek akış (simulcast kapalı): birden
  // fazla çözünürlükte AV1'in de donanımda kodlanacağı doğrulanamıyor; AV1 çözemeyen
  // izleyiciler yedek VP8'i alır.
  const hwLayers = await hardwareEncode(choice, cap, 'L1T3');
  if (hwLayers === null) return { options: shareCodecPublishOptions(choice), used: choice };
  if (hwLayers) {
    return { options: { videoCodec: choice, backupCodec: true, scalabilityMode: 'L1T3', simulcast: false }, used: choice };
  }
  if (await hardwareEncode(choice, cap)) {
    return { options: { videoCodec: choice, backupCodec: true, scalabilityMode: 'L1T1', simulcast: false }, used: choice };
  }
  // Ayardaki çözünürlükte (ör. 4K) donanım kodlayıcı yoksa 1440p / 1080p'de dene: bulanık
  // H.264'e düşmektense bir kademe düşük çözünürlükte AV1 çok daha net.
  for (const lower of SHARE_FALLBACK_CAPS) {
    if (lower.height >= cap.height) continue;
    const c: ShareCap = { ...lower, frameRate: Math.min(cap.frameRate, lower.frameRate), maxBitrate: Math.min(cap.maxBitrate, lower.maxBitrate) };
    if (await hardwareEncode(choice, c)) {
      return {
        options: { videoCodec: choice, backupCodec: true, scalabilityMode: 'L1T1', simulcast: false },
        used: choice,
        capture: c,
        note: `Ekran kartı ${choice.toUpperCase()}'i ${cap.width}×${cap.height}'de kodlayamıyor — ${c.width}×${c.height} ile paylaşılıyor.`,
      };
    }
  }
  const name = choice === 'av1' ? 'AV1' : 'VP9';
  // H.264 Windows'ta neredeyse her ekran kartında donanımla kodlanır; tarayıcı bunu da
  // "değil" diyorsa sorgu bu makinede güvenilmez demektir — yine de işlemcide AV1/VP9'dan
  // çok daha hafif olan H.264'ü kullan.
  if (canSendCodec('h264')) {
    return {
      options: { videoCodec: 'h264' },
      used: 'h264',
      note: `Bu cihazda ${name} ekran kartıyla kodlanamıyor — akıcı görüntü için H.264 kullanılıyor. Ayrıntı: Ayarlar › Ekran paylaşımı codec'i › Donanımı test et.`,
    };
  }
  return {
    options: {},
    used: 'auto',
    note: `Bu cihazda ${name} ekran kartıyla kodlanamıyor — VP8 kullanılıyor.`,
  };
}
