import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';

/**
 * expo-audio ile LiveKit aynı iOS ses oturumunu paylaşır. Çağrı sürerken "yalnız çalma" moduna geçmek
 * mikrofonu düşürür; bu yüzden ses odasındayken kayıt izni açık mod kullanılır.
 */
let inCall = false;

export function applyPlaybackMode(): Promise<void> {
  return setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: 'mixWithOthers',
    shouldPlayInBackground: false,
    allowsRecording: Platform.OS === 'ios' && inCall,
  });
}

/** Odaya bağlanmadan ÖNCE çağır: oturumun son sözünü LiveKit söylesin */
export async function setVoiceCallActive(active: boolean): Promise<void> {
  if (inCall === active) return;
  inCall = active;
  if (Platform.OS === 'ios') await applyPlaybackMode().catch(() => undefined);
}
