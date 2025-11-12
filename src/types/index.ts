export interface FIDProfile {
  fid: number;
  username: string;
  displayName: string;
  pfpUrl?: string;
  bio?: string;
  followerCount: number;
  followingCount: number;
  accountCreatedAt: Date;
  verifiedAddresses: string[];
  activeOnFarcaster: boolean;
  tier: FIDTier;
  lastUpdated: Date;
}

export enum FIDTier {
  TOP_500 = 'TOP_500',
  TOP_1K = 'TOP_1K',
  TOP_5K = 'TOP_5K',
  TOP_10K = 'TOP_10K',
  OTHER = 'OTHER'
}

export interface APEConfidenceScore {
  fid: number;
  score: number; // 0-100
  breakdown: ScoreBreakdown;
  lastCalculated: Date;
  historicalScores: HistoricalScore[];
}

export interface ScoreBreakdown {
  accountAge: number; // 0-15 points
  socialReputation: number; // 0-25 points (followers, engagement)
  tokenLaunchHistory: number; // 0-30 points (past launches & performance)
  castQuality: number; // 0-15 points (frequency, engagement)
  walletActivity: number; // 0-10 points (on-chain reputation)
  communityTrust: number; // 0-5 points (endorsements, etc.)
}

export interface HistoricalScore {
  date: Date;
  score: number;
}

export interface TokenLaunch {
  id: string;
  fid: number;
  tokenAddress: string;
  tokenName: string;
  tokenSymbol: string;
  launchedAt: Date;
  launchCastHash: string;
  launchCastText: string;
  initialMarketCap?: number;

  // Analysis
  apeConfidenceAtLaunch: number;
  analysisData: TokenAnalysis;

  // Performance tracking
  priceChange24h?: number;
  priceChange7d?: number;
  volumeTotal?: number;
  holderCount?: number;
  rugPulled: boolean;

  // User actions
  autoTradeExecuted: boolean;
  tradeAmount?: number;
}

export interface TokenAnalysis {
  creatorScore: number;
  projectDescription: string;
  sentimentScore: number; // -1 to 1
  suspiciousPatterns: string[];
  redFlags: RedFlag[];
  greenFlags: GreenFlag[];
  overallRating: 'HIGH' | 'MEDIUM' | 'LOW' | 'VERY_LOW';
  reasoning: string;
}

export interface RedFlag {
  type: 'SCAM_KEYWORDS' | 'NEW_ACCOUNT' | 'NO_FOLLOWERS' | 'SUSPICIOUS_WALLET' | 'COPY_PASTE' | 'MULTIPLE_LAUNCHES';
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  description: string;
}

export interface GreenFlag {
  type: 'ESTABLISHED_ACCOUNT' | 'HIGH_ENGAGEMENT' | 'PREVIOUS_SUCCESS' | 'VERIFIED_WALLET' | 'COMMUNITY_BACKING';
  impact: 'HIGH' | 'MEDIUM' | 'LOW';
  description: string;
}

export interface UserTradeConfig {
  userId: string;
  farcasterFid?: number;
  minConfidence: number; // 0-100
  tradeAmount: number; // in ETH
  maxDailyTrades: number;
  blacklistedCreators: number[]; // FIDs to never trade
  whitelistedCreators: number[]; // FIDs to always consider
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CastData {
  hash: string;
  fid: number;
  text: string;
  timestamp: Date;
  likes: number;
  recasts: number;
  replies: number;
  embeds: any[];
}
