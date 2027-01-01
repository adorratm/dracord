import { Module } from '@nestjs/common';
import { RemoteControlService } from './remote-control.service';
import { LivekitAdminService } from './livekit-admin.service';
import { VoicePresenceService } from './voice-presence.service';

@Module({
  providers: [VoicePresenceService, RemoteControlService, LivekitAdminService],
  exports: [VoicePresenceService, RemoteControlService, LivekitAdminService],
})
export class VoicePresenceModule {}
