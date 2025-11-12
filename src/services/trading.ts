import { createPublicClient, createWalletClient, http, parseEther, Address } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import db from '../db';
import { redis } from './redis';
import config from '../config';
import { UserTradeConfig, TokenAnalysis } from '../types';

// Uniswap V2 Router ABI (simplified - add full ABI for production)
const UNISWAP_V2_ROUTER_ABI = [
  {
    inputs: [
      { internalType: 'uint256', name: 'amountOutMin', type: 'uint256' },
      { internalType: 'address[]', name: 'path', type: 'address[]' },
      { internalType: 'address', name: 'to', type: 'address' },
      { internalType: 'uint256', name: 'deadline', type: 'uint256' },
    ],
    name: 'swapExactETHForTokens',
    outputs: [{ internalType: 'uint256[]', name: 'amounts', type: 'uint256[]' }],
    stateMutability: 'payable',
    type: 'function',
  },
] as const;

const WETH_ADDRESS = '0x4200000000000000000000000000000000000006'; // Base WETH
const UNISWAP_V2_ROUTER = '0x4752ba5dbc23f44d87826276bf6fd6b1c372ad24'; // Base UniswapV2 router

class TradingService {
  private publicClient;
  private walletClient;
  private account;
  private isEnabled: boolean;

  constructor() {
    this.isEnabled = config.ENABLE_AUTO_TRADING;

    this.publicClient = createPublicClient({
      chain: base,
      transport: http(config.BASE_RPC_URL),
    });

    if (this.isEnabled && config.PRIVATE_KEY) {
      this.account = privateKeyToAccount(config.PRIVATE_KEY as Address);

      this.walletClient = createWalletClient({
        account: this.account,
        chain: base,
        transport: http(config.BASE_RPC_URL),
      });

      console.log('✅ Trading service initialized with wallet:', this.account.address);
    } else {
      console.log('⚠️ Trading service disabled - no private key configured');
    }
  }

  /**
   * Check if any users want to auto-trade this token
   */
  async checkAndExecuteTrades(tokenAddress: string, analysis: TokenAnalysis): Promise<void> {
    if (!this.isEnabled) {
      return;
    }

    try {
      // Get all enabled trade configs
      const configs = await this.getActiveTradeConfigs();

      if (configs.length === 0) {
        return;
      }

      console.log(`  🤖 Checking ${configs.length} trade configs...`);

      for (const config of configs) {
        const shouldTrade = await this.shouldExecuteTrade(config, analysis);

        if (shouldTrade) {
          await this.executeTrade(config, tokenAddress, analysis);
        }
      }
    } catch (error) {
      console.error('Error checking trades:', error);
    }
  }

  /**
   * Determine if a trade should be executed
   */
  private async shouldExecuteTrade(
    config: UserTradeConfig,
    analysis: TokenAnalysis
  ): Promise<boolean> {
    // Check APEConfidence threshold
    if (analysis.creatorScore < config.minConfidence) {
      return false;
    }

    // Check if creator is blacklisted
    const creatorFid = analysis.creatorScore; // This should actually come from the analysis
    // if (config.blacklistedCreators.includes(creatorFid)) {
    //   return false;
    // }

    // Check daily trade limit
    const tradesToday = await this.getTradesCountToday(config.userId);
    if (tradesToday >= config.maxDailyTrades) {
      console.log(`  ⚠️ User ${config.userId} has reached daily trade limit`);
      return false;
    }

    // Check for high-severity red flags
    const highSeverityRedFlags = analysis.redFlags.filter((flag) => flag.severity === 'HIGH');
    if (highSeverityRedFlags.length > 0) {
      console.log(`  ⚠️ High-severity red flags detected, skipping trade`);
      return false;
    }

    return true;
  }

  /**
   * Execute a trade
   */
  private async executeTrade(
    config: UserTradeConfig,
    tokenAddress: string,
    analysis: TokenAnalysis
  ): Promise<void> {
    try {
      console.log(`\n  💰 Executing trade for user ${config.userId}`);
      console.log(`     Token: ${tokenAddress}`);
      console.log(`     Amount: ${config.tradeAmount} ETH`);

      if (!this.walletClient || !this.account) {
        console.log('     ⚠️ Wallet not configured, simulating trade');
        await this.recordTrade(config.userId, tokenAddress, config.tradeAmount, true);
        return;
      }

      // Calculate minimum tokens to receive (with slippage)
      const amountIn = parseEther(config.tradeAmount.toString());
      const amountOutMin = 0n; // Should calculate based on current price and slippage

      // Prepare swap path: WETH -> Token
      const path = [WETH_ADDRESS, tokenAddress as Address];

      // Set deadline (10 minutes from now)
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);

      // Execute swap
      const { request } = await this.publicClient.simulateContract({
        address: UNISWAP_V2_ROUTER as Address,
        abi: UNISWAP_V2_ROUTER_ABI,
        functionName: 'swapExactETHForTokens',
        args: [amountOutMin, path, this.account.address, deadline],
        value: amountIn,
        account: this.account,
      });

      const hash = await this.walletClient.writeContract(request);

      console.log(`     ✅ Trade executed! Hash: ${hash}`);

      // Record trade in database
      await this.recordTrade(config.userId, tokenAddress, config.tradeAmount, false, hash);

      // Update token launch record
      await db.query(
        `UPDATE token_launches
         SET auto_trade_executed = true,
             trade_amount = $1
         WHERE token_address = $2`,
        [config.tradeAmount, tokenAddress]
      );
    } catch (error) {
      console.error(`     ❌ Trade execution failed:`, error);

      // Record failed trade attempt
      await this.recordTrade(
        config.userId,
        tokenAddress,
        config.tradeAmount,
        true,
        undefined,
        error instanceof Error ? error.message : 'Unknown error'
      );
    }
  }

  /**
   * Record trade in database
   */
  private async recordTrade(
    userId: string,
    tokenAddress: string,
    amount: number,
    simulated: boolean,
    txHash?: string,
    errorMessage?: string
  ): Promise<void> {
    // Note: You'd need to create a trades table for this
    // For now, we'll just log it
    console.log('     📝 Trade recorded:', {
      userId,
      tokenAddress,
      amount,
      simulated,
      txHash,
      errorMessage,
    });
  }

  /**
   * Get active trade configurations
   */
  private async getActiveTradeConfigs(): Promise<UserTradeConfig[]> {
    const result = await db.query<UserTradeConfig>(
      `SELECT * FROM user_trade_configs WHERE enabled = true`
    );

    return result.rows.map((row) => ({
      userId: row.user_id,
      farcasterFid: row.farcaster_fid,
      minConfidence: parseFloat(row.min_confidence as any),
      tradeAmount: parseFloat(row.trade_amount as any),
      maxDailyTrades: row.max_daily_trades,
      blacklistedCreators: row.blacklisted_creators || [],
      whitelistedCreators: row.whitelisted_creators || [],
      enabled: row.enabled,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    }));
  }

  /**
   * Get number of trades executed today for a user
   */
  private async getTradesCountToday(userId: string): Promise<number> {
    // This would query a trades table
    // For now, return 0
    return 0;
  }

  /**
   * Create or update user trade configuration
   */
  async setTradeConfig(config: Partial<UserTradeConfig> & { userId: string }): Promise<void> {
    const {
      userId,
      farcasterFid,
      minConfidence = 70,
      tradeAmount = config.DEFAULT_TRADE_AMOUNT,
      maxDailyTrades = 10,
      blacklistedCreators = [],
      whitelistedCreators = [],
      enabled = true,
    } = config;

    await db.query(
      `INSERT INTO user_trade_configs
        (user_id, farcaster_fid, min_confidence, trade_amount, max_daily_trades,
         blacklisted_creators, whitelisted_creators, enabled)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (user_id)
      DO UPDATE SET
        farcaster_fid = $2,
        min_confidence = $3,
        trade_amount = $4,
        max_daily_trades = $5,
        blacklisted_creators = $6,
        whitelisted_creators = $7,
        enabled = $8,
        updated_at = NOW()`,
      [
        userId,
        farcasterFid || null,
        minConfidence,
        tradeAmount,
        maxDailyTrades,
        blacklistedCreators,
        whitelistedCreators,
        enabled,
      ]
    );

    console.log(`✅ Trade config updated for user ${userId}`);
  }

  /**
   * Get user trade configuration
   */
  async getTradeConfig(userId: string): Promise<UserTradeConfig | null> {
    const result = await db.query<UserTradeConfig>(
      `SELECT * FROM user_trade_configs WHERE user_id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return null;
    }

    const row = result.rows[0];

    return {
      userId: row.user_id,
      farcasterFid: row.farcaster_fid,
      minConfidence: parseFloat(row.min_confidence as any),
      tradeAmount: parseFloat(row.trade_amount as any),
      maxDailyTrades: row.max_daily_trades,
      blacklistedCreators: row.blacklisted_creators || [],
      whitelistedCreators: row.whitelisted_creators || [],
      enabled: row.enabled,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  /**
   * Disable trading for a user
   */
  async disableTrading(userId: string): Promise<void> {
    await db.query(
      `UPDATE user_trade_configs SET enabled = false WHERE user_id = $1`,
      [userId]
    );

    console.log(`⏸️ Trading disabled for user ${userId}`);
  }

  /**
   * Get trading statistics
   */
  async getStatistics(): Promise<any> {
    // This would query trades from a trades table
    // Placeholder for now
    return {
      totalTrades: 0,
      totalVolume: 0,
      successRate: 0,
      averageReturn: 0,
    };
  }
}

export const tradingService = new TradingService();
export default tradingService;
