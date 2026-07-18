import { io, Socket } from 'socket.io-client';
import { SOCKET_URL } from '../config';
import { store } from '../store';
import { setSnapshot, setSocketConnected } from '../store/statusSlice';
import { pushLog } from '../store/logsSlice';
import { pushOrder } from '../store/ordersSlice';
import { LogRow, OrderUpdate, StatusSnapshot } from '../types';

/**
 * Live socket bridge: pipes backend events straight into Redux so every
 * screen re-renders from a single source of truth.
 */
let socket: Socket | null = null;

export function connectSocket(): void {
  if (socket) return;
  socket = io(SOCKET_URL, {
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  socket.on('connect', () => store.dispatch(setSocketConnected(true)));
  socket.on('disconnect', () => store.dispatch(setSocketConnected(false)));
  socket.on('status', (snapshot: StatusSnapshot) => store.dispatch(setSnapshot(snapshot)));
  socket.on('log', (line: LogRow) => store.dispatch(pushLog(line)));
  socket.on('order', (update: OrderUpdate) => store.dispatch(pushOrder(update)));
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
}
