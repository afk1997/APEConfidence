import scoringService from './scoring';
import farcasterService from './farcaster';
import db from '../db';
import { CastData, TokenAnalysis, RedFlag, GreenFlag } from '../types';

class TokenAnalysisService {
  /**
   * Analyze a token launch and assign APEConfidence
   */
  async analyzeTokenLaunch(
    fid: number,
    launchCast: CastData,
    tokenAddress: string
  ): Promise<TokenAnalysis> {
    console.log(`  🔍 Analyzing token launch from FID ${fid}...`);

    // Get creator's APEConfidence score
    const creatorScore = await this.getCreatorScore(fid);

    // Analyze the launch cast
    const { sentiment, suspiciousPatterns } = await this.analyzeCast(launchCast);

    // Identify red and green flags
    const redFlags = await this.identifyRedFlags(fid, launchCast, tokenAddress);
    const greenFlags = await this.identifyGreenFlags(fid, launchCast);

    // Calculate overall rating
    const overallRating = this.calculateOverallRating(creatorScore, sentiment, redFlags, greenFlags);

    // Generate reasoning
    const reasoning = this.generateReasoning(creatorScore, sentiment, redFlags, greenFlags);

    return {
      creatorScore,
      projectDescription: this.extractProjectDescription(launchCast.text),
      sentimentScore: sentiment,
      suspiciousPatterns,
      redFlags,
      greenFlags,
      overallRating,
      reasoning,
    };
  }

  /**
   * Get creator's APEConfidence score
   */
  private async getCreatorScore(fid: number): Promise<number> {
    try {
      const score = await scoringService.calculateScore(fid);
      return score.score;
    } catch (error) {
      console.error(`Error getting score for FID ${fid}:`, error);
      return 0;
    }
  }

  /**
   * Analyze cast sentiment and content
   */
  private async analyzeCast(cast: CastData): Promise<{
    sentiment: number;
    suspiciousPatterns: string[];
  }> {
    const text = cast.text.toLowerCase();
    const suspiciousPatterns: string[] = [];

    let sentiment = 0;

    // Positive indicators
    const positiveKeywords = [
      'excited',
      'proud',
      'building',
      'community',
      'utility',
      'real',
      'project',
      'team',
      'working',
      'development',
    ];

    const positiveCount = positiveKeywords.filter((keyword) => text.includes(keyword)).length;
    sentiment += positiveCount * 0.1;

    // Negative indicators (hype/scam keywords)
    const negativeKeywords = [
      'moon',
      'lambo',
      'rich',
      'millionaire',
      '1000x',
      '100x',
      'guaranteed',
      'pump',
      'gem',
      'ape',
      'fomo',
      'to the moon',
      'get rich',
    ];

    const negativeCount = negativeKeywords.filter((keyword) => text.includes(keyword)).length;
    sentiment -= negativeCount * 0.15;

    if (negativeCount > 0) {
      suspiciousPatterns.push('Contains hype/scam keywords');
    }

    // Check for excessive emojis
    const emojiCount = (text.match(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu) || []).length;

    if (emojiCount > 10) {
      suspiciousPatterns.push('Excessive emoji usage');
      sentiment -= 0.2;
    }

    // Check for all caps
    const capsWords = text.split(' ').filter((word) => word === word.toUpperCase() && word.length > 2);

    if (capsWords.length > 3) {
      suspiciousPatterns.push('Excessive capitalization');
      sentiment -= 0.1;
    }

    // Check for very short description
    if (text.length < 50) {
      suspiciousPatterns.push('Very short description');
      sentiment -= 0.1;
    }

    // Normalize sentiment to -1 to 1 range
    sentiment = Math.max(-1, Math.min(1, sentiment));

    return { sentiment, suspiciousPatterns };
  }

  /**
   * Identify red flags
   */
  private async identifyRedFlags(
    fid: number,
    cast: CastData,
    tokenAddress: string
  ): Promise<RedFlag[]> {
    const redFlags: RedFlag[] = [];

    // Check creator's account age
    const profile = await farcasterService.getUserProfile(fid);

    if (profile) {
      const accountAge = Date.now() - profile.accountCreatedAt.getTime();
      const daysOld = accountAge / (1000 * 60 * 60 * 24);

      if (daysOld < 7) {
        redFlags.push({
          type: 'NEW_ACCOUNT',
          severity: 'HIGH',
          description: `Account is only ${daysOld.toFixed(0)} days old`,
        });
      } else if (daysOld < 30) {
        redFlags.push({
          type: 'NEW_ACCOUNT',
          severity: 'MEDIUM',
          description: `Account is ${daysOld.toFixed(0)} days old`,
        });
      }

      // Check follower count
      if (profile.followerCount < 10) {
        redFlags.push({
          type: 'NO_FOLLOWERS',
          severity: 'HIGH',
          description: `Only ${profile.followerCount} followers`,
        });
      } else if (profile.followerCount < 50) {
        redFlags.push({
          type: 'NO_FOLLOWERS',
          severity: 'MEDIUM',
          description: `Only ${profile.followerCount} followers`,
        });
      }

      // Check for unverified wallet
      if (profile.verifiedAddresses.length === 0) {
        redFlags.push({
          type: 'SUSPICIOUS_WALLET',
          severity: 'MEDIUM',
          description: 'No verified wallet addresses',
        });
      }
    }

    // Check for copy-paste launches (similar text to previous launches)
    const recentLaunches = await this.getRecentLaunchesByFID(fid, 10);

    if (recentLaunches.length > 0) {
      const similarCount = recentLaunches.filter((launch) => {
        return this.calculateSimilarity(cast.text, launch.launch_cast_text || '') > 0.8;
      }).length;

      if (similarCount > 0) {
        redFlags.push({
          type: 'COPY_PASTE',
          severity: 'HIGH',
          description: 'Launch text similar to previous launches',
        });
      }
    }

    // Check for multiple recent launches (potential spam)
    if (recentLaunches.length >= 5) {
      const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
      const recentCount = recentLaunches.filter(
        (launch) => new Date(launch.launched_at).getTime() > oneDayAgo
      ).length;

      if (recentCount >= 3) {
        redFlags.push({
          type: 'MULTIPLE_LAUNCHES',
          severity: 'HIGH',
          description: `${recentCount} launches in the last 24 hours`,
        });
      }
    }

    // Check for scam keywords
    const scamKeywords = ['guaranteed', 'risk-free', 'double your money', 'get rich quick'];
    const foundScamKeywords = scamKeywords.filter((keyword) =>
      cast.text.toLowerCase().includes(keyword)
    );

    if (foundScamKeywords.length > 0) {
      redFlags.push({
        type: 'SCAM_KEYWORDS',
        severity: 'HIGH',
        description: `Contains scam keywords: ${foundScamKeywords.join(', ')}`,
      });
    }

    return redFlags;
  }

  /**
   * Identify green flags
   */
  private async identifyGreenFlags(fid: number, cast: CastData): Promise<GreenFlag[]> {
    const greenFlags: GreenFlag[] = [];

    // Check creator's account
    const profile = await farcasterService.getUserProfile(fid);

    if (profile) {
      const accountAge = Date.now() - profile.accountCreatedAt.getTime();
      const daysOld = accountAge / (1000 * 60 * 60 * 24);

      // Established account
      if (daysOld > 180) {
        greenFlags.push({
          type: 'ESTABLISHED_ACCOUNT',
          impact: 'HIGH',
          description: `Account is ${Math.floor(daysOld)} days old`,
        });
      } else if (daysOld > 90) {
        greenFlags.push({
          type: 'ESTABLISHED_ACCOUNT',
          impact: 'MEDIUM',
          description: `Account is ${Math.floor(daysOld)} days old`,
        });
      }

      // High follower count
      if (profile.followerCount > 5000) {
        greenFlags.push({
          type: 'HIGH_ENGAGEMENT',
          impact: 'HIGH',
          description: `${profile.followerCount} followers`,
        });
      } else if (profile.followerCount > 1000) {
        greenFlags.push({
          type: 'HIGH_ENGAGEMENT',
          impact: 'MEDIUM',
          description: `${profile.followerCount} followers`,
        });
      }

      // Verified wallet
      if (profile.verifiedAddresses.length > 0) {
        greenFlags.push({
          type: 'VERIFIED_WALLET',
          impact: 'MEDIUM',
          description: `${profile.verifiedAddresses.length} verified address(es)`,
        });
      }
    }

    // Check for previous successful launches
    const launches = await this.getRecentLaunchesByFID(fid, 20);
    const successfulLaunches = launches.filter(
      (launch) => launch.price_change_7d !== null && launch.price_change_7d > 50 && !launch.rug_pulled
    );

    if (successfulLaunches.length >= 3) {
      greenFlags.push({
        type: 'PREVIOUS_SUCCESS',
        impact: 'HIGH',
        description: `${successfulLaunches.length} successful previous launches`,
      });
    } else if (successfulLaunches.length >= 1) {
      greenFlags.push({
        type: 'PREVIOUS_SUCCESS',
        impact: 'MEDIUM',
        description: `${successfulLaunches.length} successful previous launch(es)`,
      });
    }

    // Check for community backing (high engagement on launch cast)
    const totalEngagement = cast.likes + cast.recasts + cast.replies;

    if (totalEngagement > 50) {
      greenFlags.push({
        type: 'COMMUNITY_BACKING',
        impact: 'HIGH',
        description: `Launch cast has ${totalEngagement} engagements`,
      });
    } else if (totalEngagement > 20) {
      greenFlags.push({
        type: 'COMMUNITY_BACKING',
        impact: 'MEDIUM',
        description: `Launch cast has ${totalEngagement} engagements`,
      });
    }

    return greenFlags;
  }

  /**
   * Calculate overall rating
   */
  private calculateOverallRating(
    creatorScore: number,
    sentiment: number,
    redFlags: RedFlag[],
    greenFlags: GreenFlag[]
  ): 'HIGH' | 'MEDIUM' | 'LOW' | 'VERY_LOW' {
    let score = creatorScore;

    // Adjust based on sentiment
    score += sentiment * 10;

    // Penalize for red flags
    const highSeverityReds = redFlags.filter((flag) => flag.severity === 'HIGH').length;
    const mediumSeverityReds = redFlags.filter((flag) => flag.severity === 'MEDIUM').length;

    score -= highSeverityReds * 15;
    score -= mediumSeverityReds * 8;

    // Bonus for green flags
    const highImpactGreens = greenFlags.filter((flag) => flag.impact === 'HIGH').length;
    const mediumImpactGreens = greenFlags.filter((flag) => flag.impact === 'MEDIUM').length;

    score += highImpactGreens * 10;
    score += mediumImpactGreens * 5;

    // Determine rating
    if (score >= 70) {
      return 'HIGH';
    } else if (score >= 50) {
      return 'MEDIUM';
    } else if (score >= 30) {
      return 'LOW';
    } else {
      return 'VERY_LOW';
    }
  }

  /**
   * Generate reasoning text
   */
  private generateReasoning(
    creatorScore: number,
    sentiment: number,
    redFlags: RedFlag[],
    greenFlags: GreenFlag[]
  ): string {
    const parts: string[] = [];

    parts.push(`Creator APEConfidence: ${creatorScore.toFixed(1)}/100.`);

    if (sentiment > 0.3) {
      parts.push('Launch message shows positive sentiment and professionalism.');
    } else if (sentiment < -0.3) {
      parts.push('Launch message contains concerning hype or scam indicators.');
    }

    if (greenFlags.length > 0) {
      parts.push(
        `Positive indicators: ${greenFlags.map((f) => f.description).join(', ')}.`
      );
    }

    if (redFlags.length > 0) {
      parts.push(
        `Warning signs: ${redFlags.map((f) => f.description).join(', ')}.`
      );
    }

    if (redFlags.length === 0 && greenFlags.length > 3) {
      parts.push('Strong track record with no red flags.');
    } else if (redFlags.filter((f) => f.severity === 'HIGH').length > 0) {
      parts.push('Exercise extreme caution.');
    }

    return parts.join(' ');
  }

  /**
   * Extract project description from cast
   */
  private extractProjectDescription(text: string): string {
    // Remove URLs and addresses
    let description = text
      .replace(/https?:\/\/[^\s]+/g, '')
      .replace(/0x[a-fA-F0-9]{40}/g, '')
      .trim();

    // Limit length
    if (description.length > 200) {
      description = description.substring(0, 200) + '...';
    }

    return description;
  }

  /**
   * Calculate text similarity (simple implementation)
   */
  private calculateSimilarity(text1: string, text2: string): number {
    const words1 = text1.toLowerCase().split(/\s+/);
    const words2 = text2.toLowerCase().split(/\s+/);

    const set1 = new Set(words1);
    const set2 = new Set(words2);

    const intersection = new Set([...set1].filter((word) => set2.has(word)));
    const union = new Set([...set1, ...set2]);

    return intersection.size / union.size;
  }

  /**
   * Get recent launches by FID
   */
  private async getRecentLaunchesByFID(fid: number, limit: number): Promise<any[]> {
    const result = await db.query(
      `SELECT * FROM token_launches
       WHERE fid = $1
       ORDER BY launched_at DESC
       LIMIT $2`,
      [fid, limit]
    );

    return result.rows;
  }
}

export const tokenAnalysisService = new TokenAnalysisService();
export default tokenAnalysisService;
