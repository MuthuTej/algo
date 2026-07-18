import { Request, Response } from 'express';
import { TradingOrchestrator } from '../services/TradingOrchestrator';
import { istDateStr } from '../utils/time';

/** GET /positions, GET /trades, GET /logs */
export class DataController {
  public constructor(private readonly orchestrator: TradingOrchestrator) {}

  public positions = (req: Request, res: Response): void => {
    const journal = this.orchestrator.journal;
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    res.json({
      open: journal.positionRepo.getOpen(),
      today: journal.positionRepo.getByDate(date ?? istDateStr()),
      recent: journal.positionRepo.getRecent(50),
      summary: journal.getTodaySummary(),
      recentSummaries: journal.summaryRepo.getRecent(30),
    });
  };

  public trades = (req: Request, res: Response): void => {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const repo = this.orchestrator.journal.tradeRepo;
    res.json({ trades: date ? repo.getByDate(date) : repo.getRecent(limit) });
  };

  public logs = (req: Request, res: Response): void => {
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
    const level = typeof req.query.level === 'string' ? req.query.level : undefined;
    res.json({ logs: this.orchestrator.journal.getRecentLogs(limit, level) });
  };
}
