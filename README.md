# APEConfidence

**APE-in with confidence** - A comprehensive token launch analysis system powered by Farcaster reputation.

APEConfidence monitors all Clanker token launches on Base and rates them with a confidence score based on the creator's Farcaster profile, history, and reputation. Make informed decisions about which tokens to ape into.

## Features

- 🎯 **APEConfidence Score (0-100)**: Multi-factor rating system for Farcaster FIDs
- 📊 **Tiered Updates**: Different refresh rates for top users (Top 500 → hourly, Top 10K → daily)
- 🚀 **Real-time Monitoring**: Detects new Clanker token launches as they happen
- 🤖 **Automated Trading**: Set thresholds and let the system trade for you
- 📈 **Token Analysis**: Comprehensive evaluation with red/green flags
- 🔍 **Historical Tracking**: Monitor performance over time
- 🌐 **REST API**: Easy integration with your own applications

## How It Works

### APEConfidence Scoring

Each Farcaster FID receives a score from 0-100 based on:

1. **Account Age (0-15 points)**
   - Rewards established accounts
   - New accounts get lower scores

2. **Social Reputation (0-25 points)**
   - Follower count and engagement
   - Follower/following ratio
   - Cast engagement rates

3. **Token Launch History (0-30 points)**
   - Past launch performance
   - Success rate
   - Rug pull detection and penalties

4. **Cast Quality (0-15 points)**
   - Posting frequency
   - Average engagement per cast
   - Content quality signals

5. **Wallet Activity (0-10 points)**
   - Verified addresses
   - On-chain reputation

6. **Community Trust (0-5 points)**
   - Power badge holders
   - Community endorsements

### Update Tiers

Different user tiers get updated at different frequencies:

- **Top 500**: Every 10 minutes (near real-time)
- **Top 1K**: Every hour
- **Top 5K**: Every 12 hours
- **Top 10K**: Daily

### Token Launch Analysis

When a new token launches via Clanker:

1. ✅ **Detect** the launch from Farcaster casts
2. 📊 **Analyze** the creator's APEConfidence score
3. 🔍 **Evaluate** the launch message for red/green flags
4. 💰 **Execute** automated trades if thresholds are met
5. 📢 **Notify** subscribers of the launch and score

## Installation

### Prerequisites

- Node.js 18+
- PostgreSQL 14+
- Redis 6+
- Neynar API key ([get one here](https://neynar.com))

### Setup

1. **Clone the repository**

```bash
git clone https://github.com/yourusername/ape-confidence.git
cd ape-confidence
```

2. **Install dependencies**

```bash
npm install
```

3. **Configure environment**

```bash
cp .env.example .env
```

Edit `.env` with your configuration:

```env
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/apeconfidence

# Redis
REDIS_URL=redis://localhost:6379

# Farcaster
NEYNAR_API_KEY=your_neynar_api_key

# Base Chain
BASE_RPC_URL=https://mainnet.base.org
PRIVATE_KEY=your_private_key_for_trading  # Optional

# API
PORT=3000
API_SECRET=your_secret_here

# Trading (Optional)
ENABLE_AUTO_TRADING=false
DEFAULT_TRADE_AMOUNT=0.01
```

4. **Set up the database**

```bash
# Create database
createdb apeconfidence

# Run migrations
npm run migrate
```

5. **Initialize FID data**

```bash
# This will fetch top 10K Farcaster users and calculate initial scores
# Takes 10-15 minutes
npm run initialize
```

6. **Start the server**

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

## API Documentation

### Get APEConfidence Score

```bash
GET /api/score/:fid
```

**Example:**
```bash
curl http://localhost:3000/api/score/3
```

**Response:**
```json
{
  "fid": 3,
  "score": 87.5,
  "breakdown": {
    "accountAge": 15,
    "socialReputation": 23,
    "tokenLaunchHistory": 25,
    "castQuality": 14,
    "walletActivity": 8,
    "communityTrust": 2.5
  },
  "lastCalculated": "2025-01-15T10:30:00Z",
  "historicalScores": [...]
}
```

### Get Top Scores

```bash
GET /api/scores/top?limit=100
```

### Get Recent Token Launches

```bash
GET /api/launches?limit=50&minConfidence=70
```

**Response:**
```json
{
  "count": 25,
  "launches": [
    {
      "id": "uuid",
      "fid": 12345,
      "tokenAddress": "0x...",
      "tokenName": "Example Token",
      "tokenSymbol": "EXAMPLE",
      "launchedAt": "2025-01-15T10:00:00Z",
      "apeConfidenceAtLaunch": 75.5,
      "overallRating": "HIGH",
      "username": "creator",
      "displayName": "Token Creator"
    }
  ]
}
```

### Get Token Launch Details

```bash
GET /api/launch/:tokenAddress
```

### Set Trading Configuration

```bash
POST /api/trade-config
Content-Type: application/json

{
  "userId": "your-user-id",
  "minConfidence": 70,
  "tradeAmount": 0.01,
  "maxDailyTrades": 10,
  "enabled": true
}
```

### More Endpoints

- `GET /api/profile/:fid` - Get FID profile with stats
- `GET /api/launches/fid/:fid` - Get launches by a specific FID
- `GET /api/stats` - System statistics
- `POST /api/trade-config/:userId/disable` - Disable auto-trading

## Automated Trading

APEConfidence can automatically buy tokens when they meet your criteria:

1. **Configure your settings:**

```bash
curl -X POST http://localhost:3000/api/trade-config \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "your-id",
    "minConfidence": 70,
    "tradeAmount": 0.01,
    "maxDailyTrades": 5,
    "enabled": true
  }'
```

2. **Enable trading in .env:**

```env
ENABLE_AUTO_TRADING=true
PRIVATE_KEY=your_wallet_private_key
```

3. **The system will automatically:**
   - Monitor new launches
   - Check if they meet your confidence threshold
   - Execute trades on your behalf
   - Track performance

⚠️ **Warning:** Automated trading involves risk. Always:
- Start with small amounts
- Set daily limits
- Monitor performance regularly
- Never invest more than you can afford to lose

## Architecture

```
┌─────────────────────────────────────────────────┐
│              Farcaster Network                  │
│         (FID data, casts, launches)             │
└──────────────────┬──────────────────────────────┘
                   │
          ┌────────▼────────┐
          │  Neynar API     │
          └────────┬────────┘
                   │
┌──────────────────▼──────────────────────────────┐
│           APEConfidence System                  │
│                                                 │
│  ┌─────────────┐  ┌──────────────┐            │
│  │ FID Profile │  │   Scoring    │            │
│  │   Manager   │──│    Engine    │            │
│  └─────────────┘  └──────────────┘            │
│                                                 │
│  ┌─────────────┐  ┌──────────────┐            │
│  │  Clanker    │  │Token Analysis│            │
│  │  Monitor    │──│    Engine    │            │
│  └─────────────┘  └──────────────┘            │
│                                                 │
│  ┌─────────────┐  ┌──────────────┐            │
│  │  Scheduler  │  │   Trading    │            │
│  │   Service   │  │   Service    │            │
│  └─────────────┘  └──────────────┘            │
│                                                 │
│  ┌──────────────────────────────┐             │
│  │       REST API               │             │
│  └──────────────────────────────┘             │
└─────────────────────────────────────────────────┘
                   │
          ┌────────▼────────┐
          │   PostgreSQL    │
          │     + Redis     │
          └─────────────────┘
```

## Development

```bash
# Run in development mode with hot reload
npm run dev

# Build for production
npm run build

# Run tests (when implemented)
npm test

# Lint code
npm run lint
```

## Roadmap

- [ ] Historical price tracking integration
- [ ] Advanced ML-based scoring
- [ ] Discord/Telegram bot integration
- [ ] Web dashboard
- [ ] Multi-chain support
- [ ] Community voting system
- [ ] Advanced trading strategies

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see LICENSE file for details

## Disclaimer

This software is for educational and research purposes only. Cryptocurrency trading involves substantial risk of loss. The developers are not responsible for any financial losses incurred through the use of this software. Always do your own research and never invest more than you can afford to lose.

## Support

- GitHub Issues: [Report bugs](https://github.com/yourusername/ape-confidence/issues)
- Documentation: [Full docs](https://github.com/yourusername/ape-confidence/wiki)
- Discord: [Join community](https://discord.gg/yourserver)

---

Built with ❤️ for the Farcaster community
