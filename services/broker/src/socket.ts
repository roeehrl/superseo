/** Opens the one socket of the broker, always outwards, with the library `ws`. */
import { messageBytesMost, type OpenSocket } from '@superseo/browser-protocol';
import { WebSocket } from 'ws';

export const openSocket: OpenSocket = (url, protocol, events) => {
  const socket = new WebSocket(url, protocol, { maxPayload: messageBytesMost, handshakeTimeout: 10_000 });
  let isOver = false;
  const closed = (code: number) => {
    if (isOver) return;
    isOver = true;
    events.closed(code);
  };
  socket.on('message', (data) => events.message(String(data)));
  socket.on('close', closed);
  // `close` follows when the socket was open, and nothing follows when it never was.
  socket.on('error', () => closed(1006));
  return {
    send(text) {
      if (socket.readyState === WebSocket.OPEN) socket.send(text);
    },
    close(code, reason) {
      if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
      else socket.close(code, reason);
    },
  };
};
