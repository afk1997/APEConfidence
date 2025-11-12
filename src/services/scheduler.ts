import cron from 'node-cron';
import db from '../db';
import { FIDTier } from '../types';
import scoringService from './scoring';
import farcasterService from './farcaster';

class SchedulerService {
  private jobs: Map<string, cron.ScheduledTask> = new Map();

  /**
   * Initialize all scheduled jobs
   */
  async initialize(): Promise<void> {
    console.log('🕐 Initializing scheduler...');

    // Top 10K: Daily updates (at 00:00 UTC)
    this.scheduleJob('top-10k-daily', '0 0 * * *', () => this.updateTier(FIDTier.TOP_10K));

    // Top 5K: Every 12 hours (at 00:00 and 12:00 UTC)
    this.scheduleJob('top-5k-12h', '0 0,12 * * *', () => this.updateTier(FIDTier.TOP_5K));

    // Top 1K: Hourly (at minute 0)
    this.scheduleJob('top-1k-hourly', '0 * * * *', () => this.updateTier(FIDTier.TOP_1K));

    // Top 500: Every 10 minutes (more frequent for real-time monitoring)
    this.scheduleJob('top-500-frequent', '*/10 * * * *', () =>
      this.updateTier(FIDTier.TOP_500)
    );

    // Cleanup old historical scores: Daily at 01:00 UTC
    this.scheduleJob('cleanup-historical', '0 1 * * *', () => this.cleanupHistoricalScores());

    // Update token performance: Every 6 hours
    this.scheduleJob('token-performance', '0 */6 * * *', () => this.updateTokenPerformance());

    console.log('✅ Scheduler initialized with', this.jobs.size, 'jobs');
  }

  /**
   * Schedule a job
   */
  private scheduleJob(name: string, schedule: string, handler: () => Promise<void>): void {
    const job = cron.schedule(schedule, async () => {
      console.log(`⏰ Running job: ${name}`);
      const startTime = Date.now();

      try {
        await handler();
        const duration = Date.now() - startTime;
        console.log(`✅ Job ${name} completed in ${duration}ms`);
      } catch (error) {
        console.error(`❌ Job ${name} failed:`, error);
      }
    });

    this.jobs.set(name, job);
    console.log(`  ✓ Scheduled job: ${name} (${schedule})`);
  }

  /**
   * Update a specific tier
   */
  private async updateTier(tier: FIDTier): Promise<void> {
    const startedAt = new Date();

    try {
      console.log(`📊 Updating tier: ${tier}`);

      // Get FIDs for this tier
      const fids = await this.getFIDsForTier(tier);

      if (fids.length === 0) {
        console.log(`⚠️ No FIDs found for tier ${tier}`);
        return;
      }

      console.log(`  Found ${fids.length} FIDs in ${tier}`);

      // Update profiles
      await this.updateProfiles(fids);

      // Recalculate scores
      await scoringService.batchCalculateScores(fids);

      // Log the update
      await this.logUpdate(tier, 'success', fids.length, startedAt, new Date());

      console.log(`✅ Updated ${fids.length} FIDs in ${tier}`);
    } catch (error) {
      console.error(`❌ Error updating tier ${tier}:`, error);

      await this.logUpdate(
        tier,
        'error',
        0,
        startedAt,
        new Date(),
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * Get FIDs for a specific tier
   */
  private async getFIDsForTier(tier: FIDTier): Promise<number[]> {
    const result = await db.query<{ fid: number }>(
      `SELECT fid FROM fid_profiles
       WHERE tier = $1
       ORDER BY follower_count DESC`,
      [tier]
    );

    return result.rows.map((row) => row.fid);
  }

  /**
   * Update FID tiers based on rankings
   */
  async updateTiers(): Promise<void> {
    console.log('🏆 Updating FID tiers...');

    try {
      // Get all FIDs ranked by follower count
      const result = await db.query<{ fid: number }>(
        `SELECT fid FROM fid_profiles
         ORDER BY follower_count DESC`
      );

      const allFIDs = result.rows.map((row) => row.fid);

      // Assign tiers
      const updates: Array<{ tier: FIDTier; fids: number[] }> = [
        { tier: FIDTier.TOP_500, fids: allFIDs.slice(0, 500) },
        { tier: FIDTier.TOP_1K, fids: allFIDs.slice(500, 1000) },
        { tier: FIDTier.TOP_5K, fids: allFIDs.slice(1000, 5000) },
        { tier: FIDTier.TOP_10K, fids: allFIDs.slice(5000, 10000) },
      ];

      for (const { tier, fids } of updates) {
        if (fids.length > 0) {
          await db.query(
            `UPDATE fid_profiles
             SET tier = $1
             WHERE fid = ANY($2)`,
            [tier, fids]
          );

          console.log(`  ✓ Assigned ${fids.length} FIDs to ${tier}`);
        }
      }

      // Set remaining as OTHER
      const topFIDs = allFIDs.slice(0, 10000);
      await db.query(
        `UPDATE fid_profiles
         SET tier = $1
         WHERE fid != ALL($2)`,
        [FIDTier.OTHER, topFIDs]
      );

      console.log('✅ Tier update complete');
    } catch (error) {
      console.error('❌ Error updating tiers:', error);
      throw error;
    }
  }

  /**
   * Initialize FID database with top users
   */
  async initializeFIDs(): Promise<void> {
    console.log('🚀 Initializing FID database...');

    try {
      // Get top users from Farcaster
      const topFIDs = await farcasterService.getTopUsers(10000);

      console.log(`  Found ${topFIDs.length} top FIDs`);

      // Fetch profiles in batches
      const batchSize = 100;
      for (let i = 0; i < topFIDs.length; i += batchSize) {
        const batch = topFIDs.slice(i, i + batchSize);
        const profiles = await farcasterService.getBulkProfiles(batch);

        // Save profiles
        for (const profile of profiles) {
          await db.query(
            `INSERT INTO fid_profiles
              (fid, username, display_name, pfp_url, bio, follower_count,
               following_count, account_created_at, verified_addresses,
               active_on_farcaster, tier, last_updated)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
            ON CONFLICT (fid) DO NOTHING`,
            [
              profile.fid,
              profile.username,
              profile.displayName,
              profile.pfpUrl,
              profile.bio,
              profile.followerCount,
              profile.followingCount,
              profile.accountCreatedAt,
              profile.verifiedAddresses,
              profile.activeOnFarcaster,
              FIDTier.OTHER,
            ]
          );
        }

        console.log(`  ✓ Saved ${Math.min(i + batchSize, topFIDs.length)}/${topFIDs.length} profiles`);
      }

      // Assign tiers
      await this.updateTiers();

      // Calculate initial scores
      console.log('📊 Calculating initial scores...');
      await scoringService.batchCalculateScores(topFIDs);

      console.log('✅ FID database initialization complete');
    } catch (error) {
      console.error('❌ Error initializing FIDs:', error);
      throw error;
    }
  }

  /**
   * Update profiles for given FIDs
   */
  private async updateProfiles(fids: number[]): Promise<void> {
    const batchSize = 100;

    for (let i = 0; i < fids.length; i += batchSize) {
      const batch = fids.slice(i, i + batchSize);
      const profiles = await farcasterService.getBulkProfiles(batch);

      for (const profile of profiles) {
        await db.query(
          `UPDATE fid_profiles
           SET username = $2,
               display_name = $3,
               pfp_url = $4,
               bio = $5,
               follower_count = $6,
               following_count = $7,
               verified_addresses = $8,
               active_on_farcaster = $9,
               last_updated = NOW()
           WHERE fid = $1`,
          [
            profile.fid,
            profile.username,
            profile.displayName,
            profile.pfpUrl,
            profile.bio,
            profile.followerCount,
            profile.followingCount,
            profile.verifiedAddresses,
            profile.activeOnFarcaster,
          ]
        );
      }
    }
  }

  /**
   * Cleanup old historical scores (keep last 90 days)
   */
  private async cleanupHistoricalScores(): Promise<void> {
    console.log('🧹 Cleaning up old historical scores...');

    const result = await db.query(
      `DELETE FROM historical_scores
       WHERE recorded_at < NOW() - INTERVAL '90 days'`
    );

    console.log(`  ✓ Deleted ${result.rowCount} old records`);
  }

  /**
   * Update token performance metrics
   */
  private async updateTokenPerformance(): Promise<void> {
    console.log('📈 Updating token performance...');

    // This would fetch current prices and update performance metrics
    // Implementation depends on your price data source (e.g., DEX APIs)

    // Placeholder for now
    console.log('  ⚠️ Token performance update not yet implemented');
  }

  /**
   * Log update to database
   */
  private async logUpdate(
    tier: FIDTier,
    status: string,
    fidsUpdated: number,
    startedAt: Date,
    completedAt: Date,
    errorMessage?: string
  ): Promise<void> {
    await db.query(
      `INSERT INTO update_logs
        (tier, update_type, fids_updated, started_at, completed_at, status, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [tier, 'scheduled', fidsUpdated, startedAt, completedAt, status, errorMessage || null]
    );
  }

  /**
   * Stop all scheduled jobs
   */
  stop(): void {
    console.log('⏹️ Stopping scheduler...');

    for (const [name, job] of this.jobs) {
      job.stop();
      console.log(`  ✓ Stopped job: ${name}`);
    }

    this.jobs.clear();
    console.log('✅ Scheduler stopped');
  }

  /**
   * Get job status
   */
  getStatus(): Array<{ name: string; running: boolean }> {
    return Array.from(this.jobs.entries()).map(([name, job]) => ({
      name,
      running: job !== null,
    }));
  }

  /**
   * Manual trigger for a specific tier update
   */
  async manualUpdate(tier: FIDTier): Promise<void> {
    console.log(`🔧 Manual update triggered for ${tier}`);
    await this.updateTier(tier);
  }
}

export const schedulerService = new SchedulerService();
export default schedulerService;
