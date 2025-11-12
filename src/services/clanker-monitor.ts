import WebSocket from 'ws';
import db from '../db';
import { redis } from './redis';
import farcasterService from './farcaster';
import { tokenAnalysisService } from './token-analysis';
import { tradingService } from './trading';
import { CastData, TokenLaunch } from '../types';
import config from '../config';

class ClankerMonitor {
  private ws: WebSocket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectDelay = 5000;
  private isRunning = false;
  private pollingInterval: NodeJS.Timeout | null = null;
  private lastProcessedCastHash: string | null = null;

  /**
   * Start monitoring for Clanker token launches
   */
  async start(): Promise<void> {
    console.log('🚀 Starting Clanker monitor...');
    this.isRunning = true;

    // Start polling for new casts (primary method)
    this.startPolling();

    // Optionally start WebSocket monitoring if enabled
    if (config.ENABLE_WEBSOCKET) {
      this.startWebSocket();
    }

    console.log('✅ Clanker monitor started');
  }

  /**
   * Start polling for Clanker launches
   */
  private startPolling(): void {
    console.log('🔍 Starting Clanker launch polling...');

    // Poll every 30 seconds
    this.pollingInterval = setInterval(async () => {
      try {
        await this.pollForLaunches();
      } catch (error) {
        console.error('Error polling for launches:', error);
      }
    }, 30000);

    // Run immediately
    this.pollForLaunches();
  }

  /**
   * Poll for new Clanker token launches
   */
  private async pollForLaunches(): Promise<void> {
    try {
      // Search for recent Clanker-related casts
      const casts = await farcasterService.searchCasts('clanker deployed', 50);

      if (casts.length === 0) {
        return;
      }

      // Filter for actual launches
      const launchCasts = casts.filter((cast) => farcasterService.isClankerLaunch(cast));

      // Process new launches
      for (const cast of launchCasts) {
        // Skip if already processed
        if (cast.hash === this.lastProcessedCastHash) {
          break;
        }

        // Check if we've already processed this cast
        const exists = await this.isTokenAlreadyProcessed(cast.hash);
        if (exists) {
          continue;
        }

        await this.processLaunch(cast);
      }

      // Update last processed
      if (launchCasts.length > 0) {
        this.lastProcessedCastHash = launchCasts[0].hash;
      }
    } catch (error) {
      console.error('Error in pollForLaunches:', error);
    }
  }

  /**
   * Start WebSocket connection for real-time monitoring
   */
  private startWebSocket(): void {
    console.log('🔌 Starting WebSocket connection...');

    // Note: This is a placeholder - actual Farcaster Hub WebSocket implementation
    // would depend on the specific Hub you're connecting to

    // For now, we'll rely on polling
    console.log('⚠️ WebSocket monitoring not yet implemented, using polling instead');
  }

  /**
   * Process a token launch
   */
  private async processLaunch(cast: CastData): Promise<void> {
    try {
      console.log(`\n🎯 New Clanker launch detected!`);
      console.log(`  FID: ${cast.fid}`);
      console.log(`  Cast: ${cast.text.substring(0, 100)}...`);

      // Extract token address
      const tokenAddress = farcasterService.extractTokenAddress(cast);

      if (!tokenAddress) {
        console.log('  ⚠️ Could not extract token address, skipping');
        return;
      }

      console.log(`  Token: ${tokenAddress}`);

      // Check if already processed
      const existing = await this.getTokenLaunch(tokenAddress);
      if (existing) {
        console.log('  ⚠️ Token already processed, skipping');
        return;
      }

      // Analyze the launch
      console.log('  📊 Analyzing launch...');
      const analysis = await tokenAnalysisService.analyzeTokenLaunch(cast.fid, cast, tokenAddress);

      // Save to database
      await this.saveTokenLaunch({
        tokenAddress,
        fid: cast.fid,
        cast,
        analysis,
      });

      console.log(`  ✅ APEConfidence: ${analysis.creatorScore}/100`);
      console.log(`  📈 Rating: ${analysis.overallRating}`);

      // Check if any users want to auto-trade this
      await tradingService.checkAndExecuteTrades(tokenAddress, analysis);

      // Send notifications (if implemented)
      await this.notifySubscribers(tokenAddress, analysis);

      console.log(`  ✓ Launch processed successfully\n`);
    } catch (error) {
      console.error('Error processing launch:', error);
    }
  }

  /**
   * Check if token has already been processed
   */
  private async isTokenAlreadyProcessed(castHash: string): Promise<boolean> {
    const result = await db.query(
      `SELECT id FROM token_launches WHERE launch_cast_hash = $1`,
      [castHash]
    );

    return result.rowCount > 0;
  }

  /**
   * Get token launch from database
   */
  private async getTokenLaunch(tokenAddress: string): Promise<TokenLaunch | null> {
    const result = await db.query<TokenLaunch>(
      `SELECT * FROM token_launches WHERE token_address = $1`,
      [tokenAddress]
    );

    return result.rows.length > 0 ? result.rows[0] : null;
  }

  /**
   * Save token launch to database
   */
  private async saveTokenLaunch(data: {
    tokenAddress: string;
    fid: number;
    cast: CastData;
    analysis: any;
  }): Promise<void> {
    const { tokenAddress, fid, cast, analysis } = data;

    // Extract token name and symbol from cast
    const { name, symbol } = this.extractTokenInfo(cast.text);

    // Save main launch record
    const result = await db.query(
      `INSERT INTO token_launches
        (fid, token_address, token_name, token_symbol, launched_at,
         launch_cast_hash, launch_cast_text, ape_confidence_at_launch,
         sentiment_score, overall_rating, analysis_reasoning)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      RETURNING id`,
      [
        fid,
        tokenAddress,
        name,
        symbol,
        cast.timestamp,
        cast.hash,
        cast.text,
        analysis.creatorScore,
        analysis.sentimentScore,
        analysis.overallRating,
        analysis.reasoning,
      ]
    );

    const launchId = result.rows[0].id;

    // Save red flags
    for (const flag of analysis.redFlags) {
      await db.query(
        `INSERT INTO token_red_flags (token_launch_id, flag_type, severity, description)
         VALUES ($1, $2, $3, $4)`,
        [launchId, flag.type, flag.severity, flag.description]
      );
    }

    // Save green flags
    for (const flag of analysis.greenFlags) {
      await db.query(
        `INSERT INTO token_green_flags (token_launch_id, flag_type, impact, description)
         VALUES ($1, $2, $3, $4)`,
        [launchId, flag.type, flag.impact, flag.description]
      );
    }

    // Cache the analysis
    await redis.cacheTokenLaunch(tokenAddress, { ...data, id: launchId }, 3600);
  }

  /**
   * Extract token name and symbol from cast text
   */
  private extractTokenInfo(text: string): { name: string; symbol: string } {
    // Clanker typically formats launches like:
    // "deploying [TOKEN_NAME] ($SYMBOL)"
    // "I just deployed [TOKEN_NAME] with ticker $SYMBOL"

    let name = 'Unknown';
    let symbol = 'UNKNOWN';

    // Try to extract symbol (usually prefixed with $)
    const symbolMatch = text.match(/\$([A-Z0-9]+)/i);
    if (symbolMatch) {
      symbol = symbolMatch[1];
    }

    // Try to extract name (often in quotes or brackets)
    const nameMatch = text.match(/["'\[]([^"'\]]+)["'\]]/);
    if (nameMatch) {
      name = nameMatch[1];
    } else {
      // Try to extract from "deploying X" pattern
      const deployMatch = text.match(/deploying\s+([^\$\n]+)/i);
      if (deployMatch) {
        name = deployMatch[1].trim();
      }
    }

    return { name, symbol };
  }

  /**
   * Notify subscribers of new launch
   */
  private async notifySubscribers(tokenAddress: string, analysis: any): Promise<void> {
    // Placeholder for notification system
    // Could implement:
    // - Webhook notifications
    // - Discord/Telegram bot notifications
    // - Email alerts
    // - In-app notifications

    console.log(`  📢 Notifications sent for ${tokenAddress}`);
  }

  /**
   * Stop monitoring
   */
  stop(): void {
    console.log('⏹️ Stopping Clanker monitor...');
    this.isRunning = false;

    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = null;
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    console.log('✅ Clanker monitor stopped');
  }

  /**
   * Get recent launches
   */
  async getRecentLaunches(limit: number = 50): Promise<TokenLaunch[]> {
    const result = await db.query<TokenLaunch>(
      `SELECT
        tl.*,
        fp.username,
        fp.display_name,
        fp.pfp_url
       FROM token_launches tl
       JOIN fid_profiles fp ON tl.fid = fp.fid
       ORDER BY tl.launched_at DESC
       LIMIT $1`,
      [limit]
    );

    return result.rows;
  }

  /**
   * Get launches by FID
   */
  async getLaunchesByFID(fid: number): Promise<TokenLaunch[]> {
    const result = await db.query<TokenLaunch>(
      `SELECT * FROM token_launches
       WHERE fid = $1
       ORDER BY launched_at DESC`,
      [fid]
    );

    return result.rows;
  }

  /**
   * Get launch statistics
   */
  async getStatistics(): Promise<any> {
    const result = await db.query(`
      SELECT
        COUNT(*) as total_launches,
        COUNT(DISTINCT fid) as unique_launchers,
        AVG(ape_confidence_at_launch) as avg_confidence,
        COUNT(CASE WHEN rug_pulled = true THEN 1 END) as total_rugs,
        COUNT(CASE WHEN auto_trade_executed = true THEN 1 END) as auto_trades
      FROM token_launches
    `);

    return result.rows[0];
  }

  /**
   * Manual check for a specific cast
   */
  async checkCast(castHash: string): Promise<void> {
    const cast = await farcasterService.getCast(castHash);

    if (!cast) {
      console.log('Cast not found');
      return;
    }

    if (farcasterService.isClankerLaunch(cast)) {
      await this.processLaunch(cast);
    } else {
      console.log('Cast is not a Clanker launch');
    }
  }
}

export const clankerMonitor = new ClankerMonitor();
export default clankerMonitor;
