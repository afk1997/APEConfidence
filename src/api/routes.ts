import { Router, Request, Response } from 'express';
import scoringService from '../services/scoring';
import { clankerMonitor } from '../services/clanker-monitor';
import { tradingService } from '../services/trading';
import { schedulerService } from '../services/scheduler';
import db from '../db';
import { redis } from '../services/redis';

const router = Router();

/**
 * Health check endpoint
 */
router.get('/health', async (req: Request, res: Response) => {
  try {
    const dbHealthy = await db.healthCheck();
    const redisHealthy = await redis.healthCheck();

    res.json({
      status: dbHealthy && redisHealthy ? 'healthy' : 'unhealthy',
      database: dbHealthy ? 'connected' : 'disconnected',
      redis: redisHealthy ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

/**
 * Get APEConfidence score for a FID
 */
router.get('/score/:fid', async (req: Request, res: Response) => {
  try {
    const fid = parseInt(req.params.fid);

    if (isNaN(fid)) {
      return res.status(400).json({ error: 'Invalid FID' });
    }

    const score = await scoringService.calculateScore(fid);

    res.json(score);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to calculate score',
    });
  }
});

/**
 * Get top scored FIDs
 */
router.get('/scores/top', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 100;

    const result = await db.query(
      `SELECT
        s.fid,
        s.score,
        s.last_calculated,
        p.username,
        p.display_name,
        p.pfp_url,
        p.follower_count
       FROM ape_confidence_scores s
       JOIN fid_profiles p ON s.fid = p.fid
       ORDER BY s.score DESC
       LIMIT $1`,
      [limit]
    );

    res.json({
      count: result.rows.length,
      scores: result.rows,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch scores',
    });
  }
});

/**
 * Get recent token launches
 */
router.get('/launches', async (req: Request, res: Response) => {
  try {
    const limit = parseInt(req.query.limit as string) || 50;
    const minConfidence = parseFloat(req.query.minConfidence as string) || 0;

    const launches = await clankerMonitor.getRecentLaunches(limit);

    const filtered = launches.filter(
      (launch) => (launch.ape_confidence_at_launch || 0) >= minConfidence
    );

    res.json({
      count: filtered.length,
      launches: filtered,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch launches',
    });
  }
});

/**
 * Get launches by FID
 */
router.get('/launches/fid/:fid', async (req: Request, res: Response) => {
  try {
    const fid = parseInt(req.params.fid);

    if (isNaN(fid)) {
      return res.status(400).json({ error: 'Invalid FID' });
    }

    const launches = await clankerMonitor.getLaunchesByFID(fid);

    res.json({
      fid,
      count: launches.length,
      launches,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch launches',
    });
  }
});

/**
 * Get token launch details
 */
router.get('/launch/:tokenAddress', async (req: Request, res: Response) => {
  try {
    const { tokenAddress } = req.params;

    const result = await db.query(
      `SELECT
        tl.*,
        p.username,
        p.display_name,
        p.pfp_url,
        p.follower_count,
        (SELECT json_agg(json_build_object(
          'type', flag_type,
          'severity', severity,
          'description', description
        )) FROM token_red_flags WHERE token_launch_id = tl.id) as red_flags,
        (SELECT json_agg(json_build_object(
          'type', flag_type,
          'impact', impact,
          'description', description
        )) FROM token_green_flags WHERE token_launch_id = tl.id) as green_flags
       FROM token_launches tl
       JOIN fid_profiles p ON tl.fid = p.fid
       WHERE tl.token_address = $1`,
      [tokenAddress]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Token launch not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch launch details',
    });
  }
});

/**
 * Get FID profile
 */
router.get('/profile/:fid', async (req: Request, res: Response) => {
  try {
    const fid = parseInt(req.params.fid);

    if (isNaN(fid)) {
      return res.status(400).json({ error: 'Invalid FID' });
    }

    const result = await db.query(
      `SELECT
        p.*,
        s.score,
        s.last_calculated,
        (SELECT COUNT(*) FROM token_launches WHERE fid = p.fid) as total_launches,
        (SELECT COUNT(*) FROM token_launches WHERE fid = p.fid AND rug_pulled = false) as successful_launches
       FROM fid_profiles p
       LEFT JOIN ape_confidence_scores s ON p.fid = s.fid
       WHERE p.fid = $1`,
      [fid]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch profile',
    });
  }
});

/**
 * Get or create user trade configuration
 */
router.get('/trade-config/:userId', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;

    const config = await tradingService.getTradeConfig(userId);

    if (!config) {
      return res.status(404).json({ error: 'Trade config not found' });
    }

    res.json(config);
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch trade config',
    });
  }
});

/**
 * Update user trade configuration
 */
router.post('/trade-config', async (req: Request, res: Response) => {
  try {
    const {
      userId,
      farcasterFid,
      minConfidence,
      tradeAmount,
      maxDailyTrades,
      blacklistedCreators,
      whitelistedCreators,
      enabled,
    } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    await tradingService.setTradeConfig({
      userId,
      farcasterFid,
      minConfidence,
      tradeAmount,
      maxDailyTrades,
      blacklistedCreators,
      whitelistedCreators,
      enabled,
    });

    res.json({ success: true, message: 'Trade config updated' });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update trade config',
    });
  }
});

/**
 * Disable trading for a user
 */
router.post('/trade-config/:userId/disable', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;

    await tradingService.disableTrading(userId);

    res.json({ success: true, message: 'Trading disabled' });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to disable trading',
    });
  }
});

/**
 * Get system statistics
 */
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const [launchStats, tradingStats, profileStats] = await Promise.all([
      clankerMonitor.getStatistics(),
      tradingService.getStatistics(),
      db.query(`
        SELECT
          COUNT(*) as total_profiles,
          COUNT(CASE WHEN tier = 'TOP_500' THEN 1 END) as top_500,
          COUNT(CASE WHEN tier = 'TOP_1K' THEN 1 END) as top_1k,
          COUNT(CASE WHEN tier = 'TOP_5K' THEN 1 END) as top_5k,
          COUNT(CASE WHEN tier = 'TOP_10K' THEN 1 END) as top_10k,
          AVG(follower_count) as avg_followers
        FROM fid_profiles
      `),
    ]);

    res.json({
      launches: launchStats,
      trading: tradingStats,
      profiles: profileStats.rows[0],
      scheduler: schedulerService.getStatus(),
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch statistics',
    });
  }
});

/**
 * Manual trigger for score recalculation
 */
router.post('/admin/recalculate/:fid', async (req: Request, res: Response) => {
  try {
    const fid = parseInt(req.params.fid);

    if (isNaN(fid)) {
      return res.status(400).json({ error: 'Invalid FID' });
    }

    const score = await scoringService.calculateScore(fid);

    res.json({ success: true, score });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to recalculate score',
    });
  }
});

/**
 * Manual trigger for tier update
 */
router.post('/admin/update-tiers', async (req: Request, res: Response) => {
  try {
    await schedulerService.updateTiers();

    res.json({ success: true, message: 'Tiers updated' });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update tiers',
    });
  }
});

/**
 * Manual check for a specific cast
 */
router.post('/admin/check-cast', async (req: Request, res: Response) => {
  try {
    const { castHash } = req.body;

    if (!castHash) {
      return res.status(400).json({ error: 'castHash is required' });
    }

    await clankerMonitor.checkCast(castHash);

    res.json({ success: true, message: 'Cast checked' });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to check cast',
    });
  }
});

export default router;
