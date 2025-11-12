import { NeynarAPIClient } from '@neynar/nodejs-sdk';
import config from '../config';
import { FIDProfile, FIDTier, CastData } from '../types';

class FarcasterService {
  private client: NeynarAPIClient;

  constructor() {
    this.client = new NeynarAPIClient(config.NEYNAR_API_KEY);
  }

  /**
   * Fetch user profile by FID
   */
  async getUserProfile(fid: number): Promise<FIDProfile | null> {
    try {
      const response = await this.client.fetchBulkUsers([fid]);

      if (!response.users || response.users.length === 0) {
        return null;
      }

      const user = response.users[0];

      return {
        fid: user.fid,
        username: user.username,
        displayName: user.display_name || user.username,
        pfpUrl: user.pfp_url,
        bio: user.profile?.bio?.text,
        followerCount: user.follower_count || 0,
        followingCount: user.following_count || 0,
        accountCreatedAt: new Date(user.timestamp),
        verifiedAddresses: user.verified_addresses?.eth_addresses || [],
        activeOnFarcaster: user.active_status === 'active',
        tier: FIDTier.OTHER, // Will be calculated based on rank
        lastUpdated: new Date(),
      };
    } catch (error) {
      console.error(`Error fetching profile for FID ${fid}:`, error);
      return null;
    }
  }

  /**
   * Fetch multiple user profiles
   */
  async getBulkProfiles(fids: number[]): Promise<FIDProfile[]> {
    try {
      const response = await this.client.fetchBulkUsers(fids);

      if (!response.users) {
        return [];
      }

      return response.users.map((user) => ({
        fid: user.fid,
        username: user.username,
        displayName: user.display_name || user.username,
        pfpUrl: user.pfp_url,
        bio: user.profile?.bio?.text,
        followerCount: user.follower_count || 0,
        followingCount: user.following_count || 0,
        accountCreatedAt: new Date(user.timestamp),
        verifiedAddresses: user.verified_addresses?.eth_addresses || [],
        activeOnFarcaster: user.active_status === 'active',
        tier: FIDTier.OTHER,
        lastUpdated: new Date(),
      }));
    } catch (error) {
      console.error('Error fetching bulk profiles:', error);
      return [];
    }
  }

  /**
   * Get top users by follower count
   */
  async getTopUsers(limit: number = 10000): Promise<number[]> {
    try {
      // Note: Neynar doesn't have a direct "top users" endpoint
      // We'll need to maintain our own ranking or use different criteria
      // For now, we'll use the search endpoint with a workaround

      // This is a placeholder - in production, you'd want to:
      // 1. Use a different data source for rankings
      // 2. Build and maintain your own ranking system
      // 3. Use PowerBadge holders as a proxy for top users

      const powerBadgeHolders = await this.client.fetchPowerUsers({ limit });

      return powerBadgeHolders.users.map((user) => user.fid);
    } catch (error) {
      console.error('Error fetching top users:', error);
      return [];
    }
  }

  /**
   * Get recent casts by FID
   */
  async getRecentCasts(fid: number, limit: number = 100): Promise<CastData[]> {
    try {
      const response = await this.client.fetchAllCastsCreatedByUser(fid, {
        limit,
      });

      if (!response.casts) {
        return [];
      }

      return response.casts.map((cast) => ({
        hash: cast.hash,
        fid: cast.author.fid,
        text: cast.text,
        timestamp: new Date(cast.timestamp),
        likes: cast.reactions?.likes_count || 0,
        recasts: cast.reactions?.recasts_count || 0,
        replies: cast.replies?.count || 0,
        embeds: cast.embeds || [],
      }));
    } catch (error) {
      console.error(`Error fetching casts for FID ${fid}:`, error);
      return [];
    }
  }

  /**
   * Get cast by hash
   */
  async getCast(hash: string): Promise<CastData | null> {
    try {
      const response = await this.client.lookUpCastByHashOrWarpcastUrl(hash, 'hash');

      return {
        hash: response.cast.hash,
        fid: response.cast.author.fid,
        text: response.cast.text,
        timestamp: new Date(response.cast.timestamp),
        likes: response.cast.reactions?.likes_count || 0,
        recasts: response.cast.reactions?.recasts_count || 0,
        replies: response.cast.replies?.count || 0,
        embeds: response.cast.embeds || [],
      };
    } catch (error) {
      console.error(`Error fetching cast ${hash}:`, error);
      return null;
    }
  }

  /**
   * Search for casts containing specific keywords (e.g., Clanker launches)
   */
  async searchCasts(query: string, limit: number = 50): Promise<CastData[]> {
    try {
      const response = await this.client.searchCasts(query, {
        limit,
      });

      if (!response.casts) {
        return [];
      }

      return response.casts.map((cast) => ({
        hash: cast.hash,
        fid: cast.author.fid,
        text: cast.text,
        timestamp: new Date(cast.timestamp),
        likes: cast.reactions?.likes_count || 0,
        recasts: cast.reactions?.recasts_count || 0,
        replies: cast.replies?.count || 0,
        embeds: cast.embeds || [],
      }));
    } catch (error) {
      console.error(`Error searching casts for "${query}":`, error);
      return [];
    }
  }

  /**
   * Get engagement metrics for a user
   */
  async getUserEngagementMetrics(fid: number): Promise<{
    averageLikes: number;
    averageRecasts: number;
    averageReplies: number;
    totalCasts: number;
    engagementRate: number;
  }> {
    try {
      const casts = await this.getRecentCasts(fid, 50);

      if (casts.length === 0) {
        return {
          averageLikes: 0,
          averageRecasts: 0,
          averageReplies: 0,
          totalCasts: 0,
          engagementRate: 0,
        };
      }

      const totalLikes = casts.reduce((sum, cast) => sum + cast.likes, 0);
      const totalRecasts = casts.reduce((sum, cast) => sum + cast.recasts, 0);
      const totalReplies = casts.reduce((sum, cast) => sum + cast.replies, 0);

      const averageLikes = totalLikes / casts.length;
      const averageRecasts = totalRecasts / casts.length;
      const averageReplies = totalReplies / casts.length;

      // Engagement rate = (likes + recasts + replies) / (casts * followers)
      const profile = await this.getUserProfile(fid);
      const followerCount = profile?.followerCount || 1;

      const totalEngagement = totalLikes + totalRecasts + totalReplies;
      const engagementRate = (totalEngagement / (casts.length * followerCount)) * 100;

      return {
        averageLikes,
        averageRecasts,
        averageReplies,
        totalCasts: casts.length,
        engagementRate,
      };
    } catch (error) {
      console.error(`Error calculating engagement for FID ${fid}:`, error);
      return {
        averageLikes: 0,
        averageRecasts: 0,
        averageReplies: 0,
        totalCasts: 0,
        engagementRate: 0,
      };
    }
  }

  /**
   * Check if a cast is a Clanker token launch
   */
  isClankerLaunch(cast: CastData): boolean {
    const text = cast.text.toLowerCase();

    // Clanker launches typically contain these patterns
    const clankerPatterns = [
      'clanker',
      'deployed',
      'token',
      'contract',
      'launch',
      'base.org/token',
    ];

    return clankerPatterns.some((pattern) => text.includes(pattern));
  }

  /**
   * Extract token address from Clanker launch cast
   */
  extractTokenAddress(cast: CastData): string | null {
    // Look for Base chain addresses in embeds or text
    const addressRegex = /0x[a-fA-F0-9]{40}/g;

    // Check embeds first
    for (const embed of cast.embeds) {
      if (embed.url) {
        const matches = embed.url.match(addressRegex);
        if (matches && matches.length > 0) {
          return matches[0];
        }
      }
    }

    // Check text
    const matches = cast.text.match(addressRegex);
    if (matches && matches.length > 0) {
      return matches[0];
    }

    return null;
  }
}

export const farcasterService = new FarcasterService();
export default farcasterService;
