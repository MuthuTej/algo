import { io, Socket } from 'socket.io-client';
import { getBaseUrl, subscribeBaseUrl } from './baseUrl';
import { store } from '../store';
import { setSnapshot, setSocketConnected } from '../store/statusSlice';
import { pushLog } from '../store/logsSlice';
import { pushOrder } from '../store/ordersSlice';
import { LogRow, OrderUpdate, StatusSnapshot } from '../types';

/**
 * Live socket bridge: pipes backend events straight into Redux so every
 * screen re-renders from a single source of truth.
 *
 * The socket follows the URL configured in Settings — changing it tears the
 * old connection down and dials the new engine, no rebuild or app restart.
 */
let socket: Socket | null = null;
/** True between connectSocket() and disconnectSocket() — survives URL swaps. */
let wanted = false;

export function connectSocket(): void {
  wanted = true;
  openSocket();
}

export function disconnectSocket(): void {
  wanted = false;
  socket?.disconnect();
  socket = null;
}

/** Re-dial the current URL (called on every Settings change). */
function openSocket(): void {
  socket?.disconnect();
  socket = null;

  const url = getBaseUrl();
  if (!url) {
    store.dispatch(setSocketConnected(false));
    return;
  }

  socket = io(url, {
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

// Fires immediately on subscribe, but `wanted` is false until App connects.
subscribeBaseUrl(() => {
  if (wanted) openSocket();
});
