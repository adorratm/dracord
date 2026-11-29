'use client';

import { useMemo, useState } from 'react';
import { SHARE_CODECS, canSendCodec, loadShareCodec, probeEncode, resolveShareCodec, saveShareCodec, type EncodeProbe, type ShareCodec } from '../lib/share-codec';
import { loadVoiceAudioSettings, screenShareCaptureResolution } from '../lib/voice-settings';
import { SettingsSection } from './SettingsControls';
import { cn } from '../lib/cn';

type DesktopGpu = { getGpuEncodeInfo?: () => Promise<unknown> };

const fmtProbe = (p: EncodeProbe) =>
  'error' in p
    ? `${p.contentType}: hata ${p.error}`
    : `${p.contentType}: ${p.supported ? 'destekli' : 'DESTEKSİZ'} · ${p.smooth ? 'akıcı' : 'akıcı değil'} · ${p.powerEfficient ? 'EKRAN KARTI' : 'işlemci'}`;

/** Ekran kartının ekran paylaşımı codec'lerini gerçekten kodlayıp kodlayamadığını raporla */
async function runHardwareTest(): Promise<string> {
  const lines: string[] = [];
  // Paylaşım başlarken verilecek kararın aynısı (senin çözünürlük/FPS ayarınla)
  try {
    const mine = screenShareCaptureResolution(loadVoiceAudioSettings());
    const choice = loadShareCodec();
    const d = await resolveShareCodec(mine, choice);
    lines.push(`— senin ayarın: ${mine.width}x${mine.height} @${mine.frameRate}, ${Math.round(mine.maxBitrate / 1000)} kbps · seçili: ${choice}`);
    lines.push(`paylaşımda kullanılacak: ${d.used}${d.options.scalabilityMode ? ' ' + d.options.scalabilityMode : ''}${d.capture ? ` @ ${d.capture.width}x${d.capture.height}` : ''}${d.note ? ` · not: ${d.note}` : ''}`);
  } catch (e) {
    lines.push(`karar hesaplanamadı: ${e instanceof Error ? e.message : String(e)}`);
  }
  const caps = [
    { width: 1920, height: 1080, frameRate: 60, maxBitrate: 8_000_000 },
    { width: 2560, height: 1440, frameRate: 60, maxBitrate: 10_000_000 },
  ];
  for (const cap of caps) {
    lines.push(`— ${cap.width}x${cap.height} @${cap.frameRate}`);
    for (const codec of ['h264', 'vp9', 'av1'] as const) {
      const plain = await probeEncode(codec, cap);
      const svc = codec === 'h264' ? [] : await probeEncode(codec, cap, 'L1T3');
      if (!plain.length) lines.push(`${codec}: tarayıcı bu sorguyu desteklemiyor`);
      plain.forEach((p) => lines.push(fmtProbe(p)));
      svc.forEach((p) => lines.push(`${fmtProbe(p)} (L1T3)`));
    }
  }
  const desktop = (typeof window !== 'undefined' ? (window as unknown as { dracordDesktop?: DesktopGpu }).dracordDesktop : undefined);
  if (desktop?.getGpuEncodeInfo) {
    try {
      lines.push('— ekran kartı (uygulama)');
      lines.push(JSON.stringify(await desktop.getGpuEncodeInfo(), null, 1).slice(0, 6000));
    } catch (e) {
      lines.push(`ekran kartı bilgisi alınamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return lines.join('\n');
}

/** Ekran paylaşımı codec'i (deneme): H.264 / VP9 / AV1 */
export function ShareCodecSettings({ embedded = false }: { embedded?: boolean }) {
  const [codec, setCodec] = useState<ShareCodec>(() => loadShareCodec());
  const [report, setReport] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const support = useMemo(() => Object.fromEntries(SHARE_CODECS.map((c) => [c.id, canSendCodec(c.id)])) as Record<ShareCodec, boolean>, []);
  const body = (
    <>
      <div className="grid grid-cols-1 gap-2 px-space-md py-space-md sm:grid-cols-2">
        {SHARE_CODECS.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={!support[c.id]}
            aria-pressed={codec === c.id}
            onClick={() => {
              setCodec(c.id);
              saveShareCodec(c.id);
            }}
            className={cn(
              'rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              codec === c.id ? 'border-primary bg-primary-container/15' : 'border-outline-variant hover:border-primary',
            )}
          >
            <span className="block font-body-md text-on-surface">{c.label}</span>
            <span className="block font-body-sm text-on-surface-variant">{support[c.id] ? c.hint : 'Bu cihaz desteklemiyor'}</span>
          </button>
        ))}
      </div>
      <p className="px-space-md pb-space-md font-body-sm text-outline">
        Bir sonraki paylaşımda geçerli olur. VP9/AV1 seçince desteklemeyen izleyiciler için ayrıca VP8 gönderilir. Ekran kartın
        VP9/AV1'i donanımla kodlayamıyorsa akıcı kalması için otomatik olarak H.264 kullanılır. Farkı görmek için
        yayının sağ üstündeki <strong>istatistik</strong> düğmesini aç.
      </p>
      <div className="px-space-md pb-space-md">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => {
              setTesting(true);
              setCopied(false);
              void runHardwareTest()
                .then(setReport)
                .catch((e) => setReport(`Test başarısız: ${e instanceof Error ? e.message : String(e)}`))
                .finally(() => setTesting(false));
            }}
            className="rounded-lg border border-outline-variant px-3 py-1.5 font-body-sm text-on-surface hover:border-primary disabled:opacity-50"
          >
            {testing ? 'Test ediliyor…' : 'Donanımı test et'}
          </button>
          {report && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(report).then(() => setCopied(true));
              }}
              className="rounded-lg border border-outline-variant px-3 py-1.5 font-body-sm text-on-surface hover:border-primary"
            >
              {copied ? 'Kopyalandı' : 'Sonucu kopyala'}
            </button>
          )}
        </div>
        {report && (
          <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-surface-container-lowest p-2 font-mono text-[11px] leading-snug text-on-surface-variant">
            {report}
          </pre>
        )}
      </div>
    </>
  );
  return embedded ? body : <SettingsSection title="Ekran paylaşımı codec'i (deneme)">{body}</SettingsSection>;
}
