import db from '../db';
import { redis } from './redis';
import farcasterService from './farcaster';
import {
  FIDProfile,
  APEConfidenceScore,
  ScoreBreakdown,
  HistoricalScore,
} from '../types';

interface TokenPerformance {
  launches: number;
  successfulLaunches: number;
  rugPulls: number;
  averageReturn: number;
}

class ScoringService {
  /**
   * Calculate APEConfidence score for a FID
   */
  async calculateScore(fid: number): Promise<APEConfidenceScore> {
    // Check cache first
    const cachedScore = await redis.getScore(fid);
    if (cachedScore !== null) {
      const fullScore = await this.getScoreFromDB(fid);
      if (fullScore) {
        return fullScore;
      }
    }

    // Get profile
    const profile = await this.getOrFetchProfile(fid);
    if (!profile) {
      throw new Error(`Profile not found for FID ${fid}`);
    }

    // Calculate breakdown
    const breakdown: ScoreBreakdown = {
      accountAge: await this.calculateAccountAgeScore(profile),
      socialReputation: await this.calculateSocialReputationScore(profile),
      tokenLaunchHistory: await this.calculateTokenLaunchHistoryScore(fid),
      castQuality: await this.calculateCastQualityScore(fid),
      walletActivity: await this.calculateWalletActivityScore(profile),
      communityTrust: await this.calculateCommunityTrustScore(fid),
    };

    // Total score
    const totalScore =
      breakdown.accountAge +
      breakdown.socialReputation +
      breakdown.tokenLaunchHistory +
      breakdown.castQuality +
      breakdown.walletActivity +
      breakdown.communityTrust;

    // Save to database
    await this.saveScore(fid, totalScore, breakdown);

    // Cache the score
    await redis.cacheScore(fid, totalScore, 3600); // 1 hour TTL

    // Get historical scores
    const historicalScores = await this.getHistoricalScores(fid, 30);

    return {
      fid,
      score: totalScore,
      breakdown,
      lastCalculated: new Date(),
      historicalScores,
    };
  }

  /**
   * Account Age Score (0-15 points)
   * Rewards older, more established accounts
   */
  private async calculateAccountAgeScore(profile: FIDProfile): Promise<number> {
    const now = new Date();
    const accountAge = now.getTime() - profile.accountCreatedAt.getTime();
    const daysOld = accountAge / (1000 * 60 * 60 * 24);

    // Score curve:
    // < 7 days: 0-3 points
    // 7-30 days: 3-7 points
    // 30-90 days: 7-11 points
    // 90+ days: 11-15 points

    if (daysOld < 7) {
      return Math.min(3, daysOld * 0.43);
    } else if (daysOld < 30) {
      return 3 + Math.min(4, (daysOld - 7) * 0.17);
    } else if (daysOld < 90) {
      return 7 + Math.min(4, (daysOld - 30) * 0.067);
    } else {
      return Math.min(15, 11 + (daysOld - 90) * 0.01);
    }
  }

  /**
   * Social Reputation Score (0-25 points)
   * Based on followers, following ratio, and engagement
   */
  private async calculateSocialReputationScore(
    profile: FIDProfile
  ): Promise<number> {
    let score = 0;

    // Follower count (0-12 points)
    if (profile.followerCount > 10000) {
      score += 12;
    } else if (profile.followerCount > 5000) {
      score += 10;
    } else if (profile.followerCount > 1000) {
      score += 8;
    } else if (profile.followerCount > 500) {
      score += 6;
    } else if (profile.followerCount > 100) {
      score += 4;
    } else if (profile.followerCount > 50) {
      score += 2;
    }

    // Follower/following ratio (0-5 points)
    const ratio = profile.followingCount > 0
      ? profile.followerCount / profile.followingCount
      : profile.followerCount;

    if (ratio > 5) {
      score += 5;
    } else if (ratio > 2) {
      score += 4;
    } else if (ratio > 1) {
      score += 3;
    } else if (ratio > 0.5) {
      score += 2;
    } else {
      score += 1;
    }

    // Engagement rate (0-8 points)
    const engagement = await farcasterService.getUserEngagementMetrics(profile.fid);

    if (engagement.engagementRate > 10) {
      score += 8;
    } else if (engagement.engagementRate > 5) {
      score += 6;
    } else if (engagement.engagementRate > 2) {
      score += 4;
    } else if (engagement.engagementRate > 0.5) {
      score += 2;
    }

    return Math.min(25, score);
  }

  /**
   * Token Launch History Score (0-30 points)
   * Rewards successful past launches, penalizes rug pulls
   */
  private async calculateTokenLaunchHistoryScore(fid: number): Promise<number> {
    const performance = await this.getTokenPerformance(fid);

    if (performance.launches === 0) {
      return 15; // Neutral score for new launchers
    }

    let score = 0;

    // Success rate (0-15 points)
    const successRate = performance.successfulLaunches / performance.launches;
    score += successRate * 15;

    // Volume bonus (0-10 points)
    if (performance.launches >= 10 && successRate > 0.7) {
      score += 10;
    } else if (performance.launches >= 5 && successRate > 0.6) {
      score += 6;
    } else if (performance.launches >= 3 && successRate > 0.5) {
      score += 3;
    }

    // Average return bonus (0-5 points)
    if (performance.averageReturn > 500) {
      score += 5;
    } else if (performance.averageReturn > 200) {
      score += 4;
    } else if (performance.averageReturn > 100) {
      score += 3;
    } else if (performance.averageReturn > 50) {
      score += 2;
    } else if (performance.averageReturn > 0) {
      score += 1;
    }

    // Rug pull penalty
    if (performance.rugPulls > 0) {
      const penalty = performance.rugPulls * 10;
      score = Math.max(0, score - penalty);
    }

    return Math.min(30, score);
  }

  /**
   * Cast Quality Score (0-15 points)
   * Rewards consistent, quality content
   */
  private async calculateCastQualityScore(fid: number): Promise<number> {
    const casts = await farcasterService.getRecentCasts(fid, 50);

    if (casts.length === 0) {
      return 0;
    }

    let score = 0;

    // Posting frequency (0-5 points)
    const oldestCast = casts[casts.length - 1];
    const newestCast = casts[0];
    const timeSpan = newestCast.timestamp.getTime() - oldestCast.timestamp.getTime();
    const daysSpan = timeSpan / (1000 * 60 * 60 * 24);
    const castsPerDay = casts.length / daysSpan;

    if (castsPerDay >= 3) {
      score += 5;
    } else if (castsPerDay >= 1) {
      score += 4;
    } else if (castsPerDay >= 0.5) {
      score += 3;
    } else if (castsPerDay >= 0.2) {
      score += 2;
    } else {
      score += 1;
    }

    // Average engagement per cast (0-10 points)
    const totalEngagement = casts.reduce(
      (sum, cast) => sum + cast.likes + cast.recasts + cast.replies,
      0
    );
    const avgEngagement = totalEngagement / casts.length;

    if (avgEngagement > 50) {
      score += 10;
    } else if (avgEngagement > 20) {
      score += 8;
    } else if (avgEngagement > 10) {
      score += 6;
    } else if (avgEngagement > 5) {
      score += 4;
    } else if (avgEngagement > 1) {
      score += 2;
    }

    return Math.min(15, score);
  }

  /**
   * Wallet Activity Score (0-10 points)
   * Rewards verified, active wallets with good history
   */
  private async calculateWalletActivityScore(profile: FIDProfile): Promise<number> {
    let score = 0;

    // Has verified addresses (0-5 points)
    if (profile.verifiedAddresses.length > 0) {
      score += 5;
    }

    // Multiple verified addresses (0-3 points)
    if (profile.verifiedAddresses.length > 2) {
      score += 3;
    } else if (profile.verifiedAddresses.length > 1) {
      score += 2;
    }

    // Active on Farcaster (0-2 points)
    if (profile.activeOnFarcaster) {
      score += 2;
    }

    return Math.min(10, score);
  }

  /**
   * Community Trust Score (0-5 points)
   * Based on endorsements, power badge, etc.
   */
  private async calculateCommunityTrustScore(fid: number): Promise<number> {
    // This is a placeholder - in production, you'd want to:
    // 1. Check for power badge
    // 2. Check for endorsements from trusted accounts
    // 3. Check for negative reports/flags
    // 4. Check participation in communities

    // For now, we'll use a simple heuristic
    const result = await db.query(
      `SELECT follower_count FROM fid_profiles WHERE fid = $1`,
      [fid]
    );

    if (result.rows.length > 0) {
      const followerCount = result.rows[0].follower_count;

      if (followerCount > 5000) {
        return 5;
      } else if (followerCount > 1000) {
        return 4;
      } else if (followerCount > 500) {
        return 3;
      }
    }

    return 2; // Base trust score
  }

  /**
   * Get or fetch profile from cache/DB/API
   */
  private async getOrFetchProfile(fid: number): Promise<FIDProfile | null> {
    // Check cache
    const cached = await redis.getProfile(fid);
    if (cached) {
      return cached;
    }

    // Check DB
    const result = await db.query<FIDProfile>(
      `SELECT * FROM fid_profiles WHERE fid = $1`,
      [fid]
    );

    if (result.rows.length > 0) {
      const profile = this.rowToProfile(result.rows[0]);
      await redis.cacheProfile(fid, profile, 1800);
      return profile;
    }

    // Fetch from API
    const profile = await farcasterService.getUserProfile(fid);
    if (profile) {
      await this.saveProfile(profile);
      await redis.cacheProfile(fid, profile, 1800);
    }

    return profile;
  }

  /**
   * Get token launch performance for a FID
   */
  private async getTokenPerformance(fid: number): Promise<TokenPerformance> {
    const result = await db.query(
      `SELECT
        COUNT(*) as launches,
        SUM(CASE WHEN price_change_7d > 0 THEN 1 ELSE 0 END) as successful,
        SUM(CASE WHEN rug_pulled = true THEN 1 ELSE 0 END) as rugs,
        AVG(COALESCE(price_change_7d, 0)) as avg_return
      FROM token_launches
      WHERE fid = $1`,
      [fid]
    );

    const row = result.rows[0];

    return {
      launches: parseInt(row.launches) || 0,
      successfulLaunches: parseInt(row.successful) || 0,
      rugPulls: parseInt(row.rugs) || 0,
      averageReturn: parseFloat(row.avg_return) || 0,
    };
  }

  /**
   * Save score to database
   */
  private async saveScore(
    fid: number,
    score: number,
    breakdown: ScoreBreakdown
  ): Promise<void> {
    await db.query(
      `INSERT INTO ape_confidence_scores
        (fid, score, account_age_score, social_reputation_score,
         token_launch_history_score, cast_quality_score,
         wallet_activity_score, community_trust_score, last_calculated)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
      ON CONFLICT (fid)
      DO UPDATE SET
        score = $2,
        account_age_score = $3,
        social_reputation_score = $4,
        token_launch_history_score = $5,
        cast_quality_score = $6,
        wallet_activity_score = $7,
        community_trust_score = $8,
        last_calculated = NOW()`,
      [
        fid,
        score,
        breakdown.accountAge,
        breakdown.socialReputation,
        breakdown.tokenLaunchHistory,
        breakdown.castQuality,
        breakdown.walletActivity,
        breakdown.communityTrust,
      ]
    );

    // Save to historical scores
    await db.query(
      `INSERT INTO historical_scores (fid, score) VALUES ($1, $2)`,
      [fid, score]
    );
  }

  /**
   * Get score from database
   */
  private async getScoreFromDB(fid: number): Promise<APEConfidenceScore | null> {
    const result = await db.query(
      `SELECT * FROM ape_confidence_scores WHERE fid = $1`,
      [fid]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];
    const historicalScores = await this.getHistoricalScores(fid, 30);

    return {
      fid,
      score: parseFloat(row.score),
      breakdown: {
        accountAge: parseFloat(row.account_age_score),
        socialReputation: parseFloat(row.social_reputation_score),
        tokenLaunchHistory: parseFloat(row.token_launch_history_score),
        castQuality: parseFloat(row.cast_quality_score),
        walletActivity: parseFloat(row.wallet_activity_score),
        communityTrust: parseFloat(row.community_trust_score),
      },
      lastCalculated: new Date(row.last_calculated),
      historicalScores,
    };
  }

  /**
   * Get historical scores
   */
  private async getHistoricalScores(
    fid: number,
    days: number
  ): Promise<HistoricalScore[]> {
    const result = await db.query(
      `SELECT score, recorded_at
       FROM historical_scores
       WHERE fid = $1 AND recorded_at > NOW() - INTERVAL '${days} days'
       ORDER BY recorded_at DESC
       LIMIT 100`,
      [fid]
    );

    return result.rows.map((row) => ({
      date: new Date(row.recorded_at),
      score: parseFloat(row.score),
    }));
  }

  /**
   * Save profile to database
   */
  private async saveProfile(profile: FIDProfile): Promise<void> {
    await db.query(
      `INSERT INTO fid_profiles
        (fid, username, display_name, pfp_url, bio, follower_count,
         following_count, account_created_at, verified_addresses,
         active_on_farcaster, tier, last_updated)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
      ON CONFLICT (fid)
      DO UPDATE SET
        username = $2,
        display_name = $3,
        pfp_url = $4,
        bio = $5,
        follower_count = $6,
        following_count = $7,
        verified_addresses = $9,
        active_on_farcaster = $10,
        tier = $11,
        last_updated = NOW()`,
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
        profile.tier,
      ]
    );
  }

  /**
   * Convert DB row to FIDProfile
   */
  private rowToProfile(row: any): FIDProfile {
    return {
      fid: row.fid,
      username: row.username,
      displayName: row.display_name,
      pfpUrl: row.pfp_url,
      bio: row.bio,
      followerCount: row.follower_count,
      followingCount: row.following_count,
      accountCreatedAt: new Date(row.account_created_at),
      verifiedAddresses: row.verified_addresses || [],
      activeOnFarcaster: row.active_on_farcaster,
      tier: row.tier,
      lastUpdated: new Date(row.last_updated),
    };
  }

  /**
   * Batch calculate scores for multiple FIDs
   */
  async batchCalculateScores(fids: number[]): Promise<void> {
    console.log(`📊 Calculating scores for ${fids.length} FIDs...`);

    const batchSize = 10;
    for (let i = 0; i < fids.length; i += batchSize) {
      const batch = fids.slice(i, i + batchSize);

      await Promise.all(
        batch.map(async (fid) => {
          try {
            await this.calculateScore(fid);
          } catch (error) {
            console.error(`Error calculating score for FID ${fid}:`, error);
          }
        })
      );

      console.log(`  ✓ Processed ${Math.min(i + batchSize, fids.length)}/${fids.length}`);
    }

    console.log('✅ Batch score calculation complete');
  }
}

export const scoringService = new ScoringService();
export default scoringService;
