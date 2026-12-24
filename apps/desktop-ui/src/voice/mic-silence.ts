/**
 * Mikrofon tam dijital sessizlik mi veriyor (yanlış cihaz, donanım kapalı, Windows gizlilik ayarı)?
 * Susan birinin mikrofonu bile taban gürültüsü üretir; burada aranan tek bir sıfırdan farklı örnek bile gelmemesi.
 */
const POLL_MS = 100;
export const MIC_SILENT_AFTER_MS = 8_000;

/** İlk sese kadar izler; sessizlik uzarsa `onSilent`, ses gelince (veya hiç sorun yoksa) `onSound` çağrılıp durur. */
export function watchMicSilence(
  track: MediaStreamTrack,
  { isMuted, onSilent, onSound }: { isMuted: () => boolean; onSilent: () => void; onSound: () => void },
): () => void {
  const ctx = new AudioContext();
  // Yayındaki izi etkilememek için kopyası dinlenir
  const copy = track.clone();
  const source = ctx.createMediaStreamSource(new MediaStream([copy]));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 8192;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  let silentMs = 0;

  const stop = () => {
    window.clearInterval(timer);
    source.disconnect();
    copy.stop();
    if (ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  };
  const timer = window.setInterval(() => {
    if (ctx.state !== 'running') {
      void ctx.resume().catch(() => undefined);
      return;
    }
    // Sessize alınmış mikrofon da sıfır verir — ne dinle ne say
    copy.enabled = !isMuted();
    if (!copy.enabled) {
      silentMs = 0;
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    if (samples.some((v) => v !== 0)) {
      stop();
      onSound();
      return;
    }
    silentMs += POLL_MS;
    if (silentMs === MIC_SILENT_AFTER_MS) onSilent();
  }, POLL_MS);
  return stop;
}
