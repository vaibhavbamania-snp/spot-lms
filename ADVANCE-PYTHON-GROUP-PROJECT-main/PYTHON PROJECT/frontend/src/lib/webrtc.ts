import { Socket } from 'socket.io-client';

function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: process.env.NEXT_PUBLIC_STUN_URL || 'stun:stun.l.google.com:19302' },
  ];
  if (process.env.NEXT_PUBLIC_TURN_URL) {
    servers.push({
      urls: process.env.NEXT_PUBLIC_TURN_URL,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }
  return servers;
}

export interface RemotePeerStream {
  userId: string;
  name: string;
  role: string;
  stream: MediaStream;
}

export class WebRTCRoomManager {
  private socket: Socket;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private peers = new Map<string, RTCPeerConnection>();
  private peerMeta = new Map<string, { name: string; role: string }>();
  private rafId: number | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private onRemoteStreamsChange: (streams: RemotePeerStream[]) => void;
  private remoteStreams = new Map<string, RemotePeerStream>();

  constructor(socket: Socket, onRemoteStreamsChange: (streams: RemotePeerStream[]) => void) {
    this.socket = socket;
    this.onRemoteStreamsChange = onRemoteStreamsChange;
    this.bindSignaling();
  }

  private bindSignaling() {
    this.socket.on('webrtc:peer-joined', async (payload: { peerId: string; name: string; role: string }) => {
      this.peerMeta.set(payload.peerId, { name: payload.name, role: payload.role });
      if (this.localStream) {
        const pc = this.createPeerConnection(payload.peerId, payload.name, payload.role);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.socket.emit('webrtc:signal', {
          targetUserId: payload.peerId,
          type: 'offer',
          data: offer,
        });
      }
    });

    this.socket.on(
      'webrtc:signal',
      async (payload: {
        fromUserId: string;
        fromName: string;
        fromRole: string;
        type: 'offer' | 'answer' | 'ice-candidate';
        data: RTCSessionDescriptionInit | RTCIceCandidateInit;
      }) => {
        this.peerMeta.set(payload.fromUserId, { name: payload.fromName, role: payload.fromRole });
        let pc = this.peers.get(payload.fromUserId);

        if (payload.type === 'offer') {
          if (!pc) pc = this.createPeerConnection(payload.fromUserId, payload.fromName, payload.fromRole);
          await pc.setRemoteDescription(new RTCSessionDescription(payload.data as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.socket.emit('webrtc:signal', {
            targetUserId: payload.fromUserId,
            type: 'answer',
            data: answer,
          });
        } else if (payload.type === 'answer' && pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.data as RTCSessionDescriptionInit));
        } else if (payload.type === 'ice-candidate' && pc) {
          await pc.addIceCandidate(new RTCIceCandidate(payload.data as RTCIceCandidateInit)).catch(() => {});
        }
      }
    );

    this.socket.on('webrtc:peer-left', (payload: { peerId: string }) => {
      this.closePeer(payload.peerId);
    });
  }

  private createPeerConnection(peerId: string, name: string, role: string): RTCPeerConnection {
    const existing = this.peers.get(peerId);
    if (existing) existing.close();

    const pc = new RTCPeerConnection({ iceServers: getIceServers() });
    this.peers.set(peerId, pc);

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.socket.emit('webrtc:signal', {
          targetUserId: peerId,
          type: 'ice-candidate',
          data: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) {
        this.remoteStreams.set(peerId, { userId: peerId, name, role, stream });
        this.onRemoteStreamsChange(Array.from(this.remoteStreams.values()));
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.closePeer(peerId);
      }
    };

    return pc;
  }

  private closePeer(peerId: string) {
    const pc = this.peers.get(peerId);
    if (pc) {
      pc.close();
      this.peers.delete(peerId);
    }
    this.remoteStreams.delete(peerId);
    this.onRemoteStreamsChange(Array.from(this.remoteStreams.values()));
  }

  async startLocalMedia(displayName: string): Promise<{ stream: MediaStream; isFallback: boolean }> {
    this.stopFallbackLoop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      this.localStream = stream;
      this.attachLocalTracksToPeers(stream);
      return { stream, isFallback: false };
    } catch {
      const stream = this.createEmeraldFallbackStream(displayName);
      this.localStream = stream;
      this.attachLocalTracksToPeers(stream);
      return { stream, isFallback: true };
    }
  }

  private attachLocalTracksToPeers(stream: MediaStream) {
    for (const pc of this.peers.values()) {
      for (const track of stream.getTracks()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === track.kind);
        if (sender) {
          void sender.replaceTrack(track);
        } else {
          pc.addTrack(track, stream);
        }
      }
    }
  }

  // Cancelable Cyber Emerald canvas fallback (fixes old indigo theme mismatch & RAF leak)
  private createEmeraldFallbackStream(displayName: string): MediaStream {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d')!;
    let angle = 0;

    const draw = () => {
      angle += 0.03;
      ctx.fillStyle = '#070c0a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.lineWidth = 1;
      for (let x = 0; x < canvas.width; x += 48) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
      }
      for (let y = 0; y < canvas.height; y += 48) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2 - 28, 66 + Math.sin(angle) * 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(canvas.width / 2, canvas.height / 2 - 28, 52, 0, Math.PI * 2);
      ctx.fillStyle = '#059669';
      ctx.fill();

      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(displayName.charAt(0).toUpperCase(), canvas.width / 2, canvas.height / 2 - 18);

      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(displayName, canvas.width / 2, canvas.height / 2 + 68);

      ctx.font = '15px system-ui, sans-serif';
      ctx.fillStyle = '#34d399';
      ctx.fillText('Virtual Broadcast Stream Active (No Camera Detected)', canvas.width / 2, canvas.height / 2 + 96);

      this.rafId = requestAnimationFrame(draw);
    };
    draw();
    return canvas.captureStream(30);
  }

  private stopFallbackLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  async toggleScreenShare(active: boolean): Promise<MediaStream | null> {
    if (active) {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      this.screenStream = screen;
      const videoTrack = screen.getVideoTracks()[0];
      for (const pc of this.peers.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(videoTrack);
      }
      videoTrack.onended = () => {
        void this.toggleScreenShare(false);
      };
      this.socket.emit('media:state', { isScreenSharing: true });
      return screen;
    }

    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => t.stop());
      this.screenStream = null;
    }
    const camTrack = this.localStream?.getVideoTracks()[0];
    if (camTrack) {
      for (const pc of this.peers.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(camTrack);
      }
    }
    this.socket.emit('media:state', { isScreenSharing: false });
    return this.localStream;
  }

  setAudioMuted(muted: boolean) {
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.socket.emit('media:state', { isMicMuted: muted });
  }

  setVideoMuted(muted: boolean) {
    this.localStream?.getVideoTracks().forEach((t) => {
      t.enabled = !muted;
    });
    this.socket.emit('media:state', { isCameraMuted: muted });
  }

  startRecording(): boolean {
    if (!this.localStream || typeof MediaRecorder === 'undefined') return false;
    this.recordedChunks = [];
    this.mediaRecorder = new MediaRecorder(this.localStream, { mimeType: 'video/webm' });
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.recordedChunks.push(e.data);
    };
    this.mediaRecorder.start(1000);
    return true;
  }

  stopRecordingAndDownload(filename = 'spot-class-recording.webm') {
    if (!this.mediaRecorder) return;
    this.mediaRecorder.onstop = () => {
      const blob = new Blob(this.recordedChunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.recordedChunks = [];
    };
    this.mediaRecorder.stop();
    this.mediaRecorder = null;
  }

  async offerToExistingPeers(peers: Array<{ userId: string; name: string; role: string }>, myUserId: string) {
    for (const peer of peers) {
      if (peer.userId === myUserId) continue;
      if (this.peers.has(peer.userId)) continue;
      const pc = this.createPeerConnection(peer.userId, peer.name, peer.role);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.socket.emit('webrtc:signal', {
        targetUserId: peer.userId,
        type: 'offer',
        data: offer,
      });
    }
  }

  destroy() {
    this.stopFallbackLoop();
    this.socket.off('webrtc:peer-joined');
    this.socket.off('webrtc:signal');
    this.socket.off('webrtc:peer-left');
    for (const pc of this.peers.values()) pc.close();
    this.peers.clear();
    this.remoteStreams.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.screenStream?.getTracks().forEach((t) => t.stop());
    if (this.mediaRecorder) {
      this.mediaRecorder.stop();
      this.mediaRecorder = null;
    }
  }
}
