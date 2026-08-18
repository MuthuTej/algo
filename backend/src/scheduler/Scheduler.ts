import cron, { ScheduledTask } from 'node-cron';
import { CRON, IST_TZ } from '../config/constants';
import { ExitReason } from '../types';
import { TradingOrchestrator } from '../services/TradingOrchestrator';

/**
 * Scheduler — node-cron entries, all evaluated in IST, weekdays only
 * (the '1-5' day-of-week field). NSE holidays are handled implicitly:
 * login fails soft / no candle appears, and the engine simply idles.
 *
 *   09:00  login + connect feed
 *   09:21  read the 09:20 1-min candle, arm CE/PE entries
 *   15:20  square off all positions
 *   15:30  logout + finalise day
 */
export class Scheduler {
  private tasks: ScheduledTask[] = [];

  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  public start(): void {
    const tz = { timezone: IST_TZ };
    const journal = this.orchestrator.journal;

    this.tasks = [
      cron.schedule(
        CRON.LOGIN,
        () => {
          journal.record('info', 'Scheduler', '09:00 — login routine');
          void this.orchestrator.loginRoutine();
        },
        tz,
      ),
      cron.schedule(
        CRON.INIT_STRATEGY,
        () => {
          journal.record('info', 'Scheduler', '09:21 — strategy init routine');
          void this.orchestrator.strategyInitRoutine();
        },
        tz,
      ),
      cron.schedule(
        CRON.SQUARE_OFF,
        () => {
          journal.record('info', 'Scheduler', '15:20 — square-off routine');
          void this.orchestrator.squareOffAll(ExitReason.SQUARE_OFF);
        },
        tz,
      ),
      cron.schedule(
        CRON.MARKET_CLOSE,
        () => {
          journal.record('info', 'Scheduler', '15:30 — market close routine');
          void this.orchestrator.marketCloseRoutine();
        },
        tz,
      ),
    ];
    journal.record('info', 'Scheduler', 'Cron jobs scheduled (IST, weekdays)', {
      login: CRON.LOGIN,
      init: CRON.INIT_STRATEGY,
      squareOff: CRON.SQUARE_OFF,
      close: CRON.MARKET_CLOSE,
    });
  }

  public stop(): void {
    for (const task of this.tasks) task.stop();
    this.tasks = [];
  }
}
