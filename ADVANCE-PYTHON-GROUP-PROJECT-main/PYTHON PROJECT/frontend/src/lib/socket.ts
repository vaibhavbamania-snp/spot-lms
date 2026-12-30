import { io, Socket } from 'socket.io-client';
import { getAccessToken } from './api';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';

let socketInstance: Socket | null = null;

/**
 * Singleton Socket.IO client manager.
 * Always passes the latest access token on connect/reconnect,
 * permanently fixing the stale-socket reference bug from the legacy vanilla JS app.
 */
export function getSocket(): Socket {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1500,
      auth: (cb) => {
        cb({ token: getAccessToken() });
      },
    });
  } else if (!socketInstance.connected) {
    socketInstance.connect();
  }
  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
