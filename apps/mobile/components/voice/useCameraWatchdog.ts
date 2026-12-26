import { useEffect, type RefObject } from 'react';
import { AppState } from 'react-native';
import { ConnectionState, Track, type LocalVideoTrack, type Room } from 'livekit-client';
import { INITIAL_CAMERA_HEALTH, nextCameraHealth } from '@dracord/sdk';

const CHECK_MS = 2000;
/** İzin geri alındıysa ya da kamera başka uygulamadaysa sonsuza dek deneme */
const MAX_ATTEMPTS = 3;

/** Kameradan çıkan kare sayısı; izleyen yokken yayın duraklar ve sayaç durur, o zaman null */
async function readCapturedFrames(track: LocalVideoTrack | undefined): Promise<number | null> {
  const sender = track?.sender;
  if (!sender || !sender.getParameters().encodings?.some((e) => e.active !== false)) return null;
  const stats = await sender.getStats().catch(() => null);
  let frames: number | null = null;
  stats?.forEach((s: { type?: string; frames?: number }) => {
    if (s.type === 'media-source' && typeof s.frames === 'number') frames = s.frames;
  });
  return frames;
}

/** Bildirim, arama ya da arka plan kamerayı durdurduysa uygulama öndeyken geri açar */
export function useCameraWatchdog(opts: {
  active: boolean;
  roomRef: RefObject<Room | null>;
  wantedRef: RefObject<boolean>;
  facingRef: RefObject<'user' | 'environment'>;
  onRecovered: (room: Room) => void;
}): void {
  const { active, roomRef, wantedRef, facingRef, onRecovered } = opts;
  useEffect(() => {
    if (!active) return;
    let health = INITIAL_CAMERA_HEALTH;
    let attempts = 0;
    let busy = false;
    let disposed = false;

    const check = async () => {
      const room = roomRef.current;
      if (AppState.currentState !== 'active' || room?.state !== ConnectionState.Connected) {
        health = INITIAL_CAMERA_HEALTH;
        return;
      }
      const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track as
        | LocalVideoTrack
        | undefined;
      const enabled = room.localParticipant.isCameraEnabled;
      const frames = wantedRef.current && enabled ? await readCapturedFrames(track) : null;
      const next = nextCameraHealth(health, { wanted: wantedRef.current, enabled, frames });
      // Kare gerçekten akıyorsa önceki deneme işe yaramış demektir
      if (frames !== null && health.lastFrames !== null && frames > health.lastFrames) attempts = 0;
      health = next.health;
      if (disposed || next.action === 'none' || attempts >= MAX_ATTEMPTS) return;
      // Ölçüm sürerken kullanıcı kapatmış olabilir
      if (!wantedRef.current || roomRef.current !== room) return;
      attempts += 1;
      try {
        if (next.action === 'restart' && track) await track.restartTrack({ facingMode: facingRef.current });
        else await room.localParticipant.setCameraEnabled(true, { facingMode: facingRef.current });
        if (!wantedRef.current) await room.localParticipant.setCameraEnabled(false);
        onRecovered(room);
      } catch (err) {
        console.warn('[voice] kamera geri açılamadı', err);
      }
    };

    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void check().finally(() => {
        busy = false;
      });
    }, CHECK_MS);
    // Öne her dönüşte yeniden denemeye izin ver
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') attempts = 0;
    });
    return () => {
      disposed = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [active, roomRef, wantedRef, facingRef, onRecovered]);
}
