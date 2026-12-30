'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  Circle,
  Square,
  Radio,
} from 'lucide-react';
import { getSocket } from '@/lib/socket';
import { WebRTCRoomManager, RemotePeerStream } from '@/lib/webrtc';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { useNotificationStore } from '@/store/notification.store';

function RemoteVideoTile({ peer }: { peer: RemotePeerStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = peer.stream;
  }, [peer.stream]);

  return (
    <div className="relative rounded-xl overflow-hidden bg-black aspect-video border border-surface-border">
      <video ref={ref} autoPlay playsInline className="w-full h-full object-cover" />
      <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/70 text-white text-xs font-semibold">
        {peer.name} ({peer.role})
      </div>
    </div>
  );
}

export function WebRTCStage({
  displayName,
  isTeacher,
  existingPeers,
  myUserId,
}: {
  displayName: string;
  isTeacher: boolean;
  existingPeers: Array<{ userId: string; name: string; role: string }>;
  myUserId: string;
}) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const managerRef = useRef<WebRTCRoomManager | null>(null);
  const pushToast = useNotificationStore((s) => s.pushToast);

  const [started, setStarted] = useState(false);
  const [isFallback, setIsFallback] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [remotePeers, setRemotePeers] = useState<RemotePeerStream[]>([]);

  useEffect(() => {
    const socket = getSocket();
    const mgr = new WebRTCRoomManager(socket, (streams) => setRemotePeers(streams));
    managerRef.current = mgr;

    const onForceMute = () => {
      setMicMuted(true);
      mgr.setAudioMuted(true);
      pushToast({ title: 'Microphone Muted', description: 'Muted by classroom host.', variant: 'warning' });
    };
    socket.on('media:force-mute', onForceMute);

    return () => {
      socket.off('media:force-mute', onForceMute);
      mgr.destroy();
      managerRef.current = null;
    };
  }, [pushToast]);

  const startBroadcast = async () => {
    if (!managerRef.current) return;
    const { stream, isFallback: fb } = await managerRef.current.startLocalMedia(displayName);
    setIsFallback(fb);
    setStarted(true);
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
    await managerRef.current.offerToExistingPeers(existingPeers, myUserId);
    pushToast({
      title: fb ? 'Virtual Stream Started' : 'Live Media Active',
      description: fb
        ? 'No camera/mic found — broadcasting Cyber Emerald fallback canvas.'
        : 'Camera and microphone connected.',
      variant: 'success',
    });
  };

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    managerRef.current?.setAudioMuted(next);
  };

  const toggleCam = () => {
    const next = !camMuted;
    setCamMuted(next);
    managerRef.current?.setVideoMuted(next);
  };

  const toggleShare = async () => {
    if (!managerRef.current) return;
    const next = !sharing;
    try {
      const stream = await managerRef.current.toggleScreenShare(next);
      setSharing(next);
      if (localVideoRef.current && stream) localVideoRef.current.srcObject = stream;
    } catch {
      pushToast({ title: 'Screen share cancelled', variant: 'info' });
    }
  };

  const toggleRecord = () => {
    if (!managerRef.current) return;
    if (!recording) {
      const ok = managerRef.current.startRecording();
      if (ok) {
        setRecording(true);
        pushToast({ title: 'Recording Started', description: 'Local WebM recording active.', variant: 'info' });
      }
    } else {
      managerRef.current.stopRecordingAndDownload();
      setRecording(false);
      pushToast({ title: 'Recording Saved', description: 'Downloaded classroom recording (.webm).', variant: 'success' });
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative rounded-2xl overflow-hidden bg-black aspect-video border border-surface-border shadow-lg">
        <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-contain" />
        {!started && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070c0a]/90 text-white gap-3 p-4 text-center">
            <Radio className="w-10 h-10 text-emerald-400" aria-hidden="true" />
            <p className="font-display font-bold text-lg">
              {isTeacher ? 'Ready to Broadcast Live' : 'Join Live Audio / Video'}
            </p>
            <Button onClick={startBroadcast}>
              {isTeacher ? 'Start Live Camera' : 'Enable Camera / Mic'}
            </Button>
          </div>
        )}
        <div className="absolute top-3 left-3 flex items-center gap-2 flex-wrap">
          <Badge variant={started ? 'emerald' : 'neutral'}>
            {started ? (isFallback ? 'Virtual Fallback' : 'Live Video') : 'Standby'}
          </Badge>
          {recording && <Badge variant="danger">REC</Badge>}
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between flex-wrap gap-2 bg-surface-elevated border border-surface-border rounded-xl p-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="icon"
            variant={micMuted ? 'danger' : 'secondary'}
            onClick={toggleMic}
            disabled={!started}
            aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {micMuted ? <MicOff className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
          </Button>
          <Button
            size="icon"
            variant={camMuted ? 'danger' : 'secondary'}
            onClick={toggleCam}
            disabled={!started}
            aria-label={camMuted ? 'Turn camera on' : 'Turn camera off'}
          >
            {camMuted ? <VideoOff className="w-4 h-4" aria-hidden="true" /> : <Video className="w-4 h-4" aria-hidden="true" />}
          </Button>
          <Button
            size="sm"
            variant={sharing ? 'primary' : 'secondary'}
            onClick={toggleShare}
            disabled={!started}
            aria-label="Toggle screen sharing"
          >
            <MonitorUp className="w-4 h-4" aria-hidden="true" />
            {sharing ? 'Stop Share' : 'Share Screen'}
          </Button>
          {isTeacher && (
            <Button
              size="sm"
              variant={recording ? 'danger' : 'secondary'}
              onClick={toggleRecord}
              disabled={!started}
              aria-label="Toggle class recording"
            >
              {recording ? <Square className="w-3.5 h-3.5" aria-hidden="true" /> : <Circle className="w-3.5 h-3.5" aria-hidden="true" />}
              {recording ? 'Stop & Save' : 'Record'}
            </Button>
          )}
        </div>
        <span className="text-xs text-ink-muted font-mono">
          {remotePeers.length} remote stream{remotePeers.length === 1 ? '' : 's'}
        </span>
      </div>

      {remotePeers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {remotePeers.map((peer) => (
            <RemoteVideoTile key={peer.userId} peer={peer} />
          ))}
        </div>
      )}
    </div>
  );
}
