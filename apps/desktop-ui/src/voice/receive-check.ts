import { DRACORD_BOT_USER_ID } from '@dracord/types';
import { Track, type RemoteTrackPublication, type Room } from 'livekit-client';

/** Bu kadar denetim boyunca tek ses örneği gelmediyse mikrofon ölü sayılır */
const DEAD_CHECKS = 3;

type Seen = { energy: number; quiet: number; stuck: number };

/**
 * Gelen sesi ölçer. Sunucu "konuşuyor" derken bize ses ulaşmıyorsa aboneliği yeniler.
 * Paket gelip de içi hep boşsa sorun karşı tarafın mikrofonudur; o kişinin adını döndürür.
 */
export function createReceiveCheck(): (room: Room) => Promise<string | null> {
  const seen = new WeakMap<object, Seen>();
  return async (room) => {
    let silentName: string | null = null;
    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.Microphone) as RemoteTrackPublication | undefined;
      const track = pub?.track;
      if (!pub || !track || pub.isMuted || !pub.isEnabled || p.identity === DRACORD_BOT_USER_ID) continue;
      const stats = await track.getRTCStatsReport().catch(() => undefined);
      let energy = 0;
      let packets = 0;
      stats?.forEach((s: { type: string; totalAudioEnergy?: number; packetsReceived?: number }) => {
        if (s.type !== 'inbound-rtp') return;
        energy = s.totalAudioEnergy ?? 0;
        packets = s.packetsReceived ?? 0;
      });
      const last = seen.get(track) ?? { energy: 0, quiet: 0, stuck: 0 };
      const grew = energy > last.energy;
      const quiet = energy === 0 && packets > 0 ? last.quiet + 1 : 0;
      const stuck = p.isSpeaking && !grew ? last.stuck + 1 : 0;
      seen.set(track, { energy, quiet, stuck });
      if (stuck >= 2) {
        seen.delete(track);
        pub.setSubscribed(false);
        window.setTimeout(() => pub.setSubscribed(true), 300);
      } else if (quiet >= DEAD_CHECKS) {
        silentName ??= p.name || 'Karşıdaki';
      }
    }
    return silentName;
  };
}
