import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { moduleLogger } from '../utils/logger';
import { TradingOrchestrator } from '../services/TradingOrchestrator';

const log = moduleLogger('SocketServer');

/**
 * Socket.IO bridge — streams live engine state to the React Native app.
 *
 * Server → client events:
 *   'status' StatusSnapshot   full snapshot (state, connections, position,
 *                             entry, LTP, highest, SL, PnL, legs)
 *   'tick'   { token, ltp }
 *   'order'  order lifecycle updates
 *   'log'    journal lines
 */
export class SocketServer {
  private io: SocketIOServer | null = null;

  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  public attach(server: HttpServer): void {
    this.io = new SocketIOServer(server, {
      cors: { origin: '*' }, // personal single-user tool on a private URL
    });

    this.io.on('connection', (socket) => {
      log.info('Dashboard connected', { id: socket.id });
      // Send the full picture immediately so the app renders without waiting.
      socket.emit('status', this.orchestrator.buildSnapshot());
      socket.on('disconnect', () => log.info('Dashboard disconnected', { id: socket.id }));
    });

    // Fan out orchestrator events to every connected dashboard.
    this.orchestrator.on('status', (snapshot) => this.io?.emit('status', snapshot));
    this.orchestrator.on('tick', (tick) => this.io?.emit('tick', tick));
    this.orchestrator.on('order', (update) => this.io?.emit('order', update));
    this.orchestrator.on('log', (line) => this.io?.emit('log', line));
  }

  public close(): void {
    this.io?.close();
    this.io = null;
  }
}
