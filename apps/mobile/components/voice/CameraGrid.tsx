import { Text, View, useWindowDimensions } from 'react-native';
import { VideoView as LiveKitVideoView } from '@livekit/react-native';
import { colors } from '@dracord/app-theme';
import { useKeepScreenOn } from '../../lib/keep-screen-on';
import { Icon } from '../Icon';
import { useVoiceSession, type VoicePeer } from './VoiceSession';

const GAP = 8;
/** Üst ScrollView'in yatay iç boşluğu (VoiceRoom: padding 12) */
const PARENT_PADDING = 12;
const TILE_RATIO = 3 / 4; // yükseklik / genişlik

type Props = {
  /** Kendi kullanıcı id — ön kamerada ayna görüntü için */
  selfId?: string;
};

/** Ses odasında kamerası açık katılımcıların video kareleri (kendin dahil) */
export function CameraGrid({ selfId }: Props) {
  const voice = useVoiceSession();
  const { width } = useWindowDimensions();
  const cameraPeers = voice.peers.filter((p) => p.camera);
  useKeepScreenOn(cameraPeers.length > 0);
  if (cameraPeers.length === 0) return null;

  const columns = cameraPeers.length === 1 ? 1 : 2;
  const tileWidth = (width - PARENT_PADDING * 2 - GAP * (columns - 1)) / columns;
  const tileHeight = Math.round(tileWidth * TILE_RATIO);

  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: GAP,
        marginBottom: 4,
      }}
    >
      {cameraPeers.map((peer) => (
        <CameraTile
          key={peer.id}
          peer={peer}
          isSelf={peer.id === selfId}
          mirror={peer.id === selfId && voice.cameraFacing === 'user'}
          width={tileWidth}
          height={tileHeight}
        />
      ))}
    </View>
  );
}

function CameraTile({
  peer,
  isSelf,
  mirror,
  width,
  height,
}: {
  peer: VoicePeer;
  isSelf: boolean;
  mirror: boolean;
  width: number;
  height: number;
}) {
  const voice = useVoiceSession();
  const track = voice.getCameraTrack(peer.id);
  const label = isSelf ? `${peer.name} (sen)` : peer.name;

  return (
    <View
      style={{
        width,
        height,
        borderRadius: 12,
        overflow: 'hidden',
        backgroundColor: '#000',
      }}
      accessibilityLabel={`${label} kamerası`}
    >
      {track ? (
        <LiveKitVideoView
          style={{ flex: 1 }}
          videoTrack={track as never}
          objectFit="cover"
          mirror={mirror}
        />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="videocam" size={28} color={colors.textMuted} />
          <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>Bağlanıyor…</Text>
        </View>
      )}
      <View
        style={{
          position: 'absolute',
          left: 6,
          bottom: 6,
          maxWidth: width - 12,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: 8,
          backgroundColor: 'rgba(0,0,0,0.55)',
        }}
      >
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '600' }} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {/* Çerçeve üstte ayrı katman: kenarlık videoyu yeniden boyutlandırınca görüntü siyah kırpıyordu */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: peer.speaking ? colors.primary : 'transparent',
        }}
      />
    </View>
  );
}
