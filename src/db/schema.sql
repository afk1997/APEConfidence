-- APEConfidence Database Schema

-- FID Profiles Table
CREATE TABLE fid_profiles (
  fid INTEGER PRIMARY KEY,
  username VARCHAR(255) NOT NULL,
  display_name VARCHAR(255),
  pfp_url TEXT,
  bio TEXT,
  follower_count INTEGER DEFAULT 0,
  following_count INTEGER DEFAULT 0,
  account_created_at TIMESTAMP NOT NULL,
  verified_addresses TEXT[], -- Array of ETH addresses
  active_on_farcaster BOOLEAN DEFAULT true,
  tier VARCHAR(20) NOT NULL DEFAULT 'OTHER',
  last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_fid_tier ON fid_profiles(tier);
CREATE INDEX idx_fid_last_updated ON fid_profiles(last_updated);
CREATE INDEX idx_fid_follower_count ON fid_profiles(follower_count DESC);

-- APEConfidence Scores Table
CREATE TABLE ape_confidence_scores (
  id SERIAL PRIMARY KEY,
  fid INTEGER NOT NULL REFERENCES fid_profiles(fid) ON DELETE CASCADE,
  score DECIMAL(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),

  -- Score breakdown
  account_age_score DECIMAL(4,2) DEFAULT 0,
  social_reputation_score DECIMAL(4,2) DEFAULT 0,
  token_launch_history_score DECIMAL(4,2) DEFAULT 0,
  cast_quality_score DECIMAL(4,2) DEFAULT 0,
  wallet_activity_score DECIMAL(4,2) DEFAULT 0,
  community_trust_score DECIMAL(4,2) DEFAULT 0,

  last_calculated TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

  UNIQUE(fid)
);

CREATE INDEX idx_scores_fid ON ape_confidence_scores(fid);
CREATE INDEX idx_scores_score ON ape_confidence_scores(score DESC);

-- Historical Scores Table
CREATE TABLE historical_scores (
  id SERIAL PRIMARY KEY,
  fid INTEGER NOT NULL REFERENCES fid_profiles(fid) ON DELETE CASCADE,
  score DECIMAL(5,2) NOT NULL,
  recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_historical_fid_date ON historical_scores(fid, recorded_at DESC);

-- Token Launches Table
CREATE TABLE token_launches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fid INTEGER NOT NULL REFERENCES fid_profiles(fid),
  token_address VARCHAR(42) NOT NULL UNIQUE,
  token_name VARCHAR(255) NOT NULL,
  token_symbol VARCHAR(50) NOT NULL,
  launched_at TIMESTAMP NOT NULL,
  launch_cast_hash VARCHAR(66) NOT NULL,
  launch_cast_text TEXT,
  initial_market_cap DECIMAL(20,2),

  -- Analysis at launch
  ape_confidence_at_launch DECIMAL(5,2),
  sentiment_score DECIMAL(4,2),
  overall_rating VARCHAR(20),
  analysis_reasoning TEXT,

  -- Performance tracking
  price_change_24h DECIMAL(10,4),
  price_change_7d DECIMAL(10,4),
  volume_total DECIMAL(20,2),
  holder_count INTEGER,
  rug_pulled BOOLEAN DEFAULT false,

  -- Trading
  auto_trade_executed BOOLEAN DEFAULT false,
  trade_amount DECIMAL(20,8),

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_launches_fid ON token_launches(fid);
CREATE INDEX idx_launches_date ON token_launches(launched_at DESC);
CREATE INDEX idx_launches_confidence ON token_launches(ape_confidence_at_launch DESC);
CREATE INDEX idx_launches_token_address ON token_launches(token_address);

-- Red Flags Table
CREATE TABLE token_red_flags (
  id SERIAL PRIMARY KEY,
  token_launch_id UUID NOT NULL REFERENCES token_launches(id) ON DELETE CASCADE,
  flag_type VARCHAR(50) NOT NULL,
  severity VARCHAR(20) NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_red_flags_launch ON token_red_flags(token_launch_id);

-- Green Flags Table
CREATE TABLE token_green_flags (
  id SERIAL PRIMARY KEY,
  token_launch_id UUID NOT NULL REFERENCES token_launches(id) ON DELETE CASCADE,
  flag_type VARCHAR(50) NOT NULL,
  impact VARCHAR(20) NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_green_flags_launch ON token_green_flags(token_launch_id);

-- User Trade Configurations Table
CREATE TABLE user_trade_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR(255) NOT NULL UNIQUE,
  farcaster_fid INTEGER,
  min_confidence DECIMAL(5,2) NOT NULL CHECK (min_confidence >= 0 AND min_confidence <= 100),
  trade_amount DECIMAL(20,8) NOT NULL,
  max_daily_trades INTEGER DEFAULT 10,
  blacklisted_creators INTEGER[],
  whitelisted_creators INTEGER[],
  enabled BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_trade_configs_user ON user_trade_configs(user_id);
CREATE INDEX idx_trade_configs_enabled ON user_trade_configs(enabled);

-- Cast History Table (for top 500 monitoring)
CREATE TABLE cast_history (
  id SERIAL PRIMARY KEY,
  fid INTEGER NOT NULL REFERENCES fid_profiles(fid),
  cast_hash VARCHAR(66) NOT NULL UNIQUE,
  cast_text TEXT,
  timestamp TIMESTAMP NOT NULL,
  likes INTEGER DEFAULT 0,
  recasts INTEGER DEFAULT 0,
  replies INTEGER DEFAULT 0,
  embeds JSONB,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_cast_history_fid ON cast_history(fid, timestamp DESC);
CREATE INDEX idx_cast_history_hash ON cast_history(cast_hash);

-- Update Logs Table (track when each tier was last updated)
CREATE TABLE update_logs (
  id SERIAL PRIMARY KEY,
  tier VARCHAR(20) NOT NULL,
  update_type VARCHAR(50) NOT NULL,
  fids_updated INTEGER NOT NULL,
  started_at TIMESTAMP NOT NULL,
  completed_at TIMESTAMP NOT NULL,
  status VARCHAR(20) NOT NULL,
  error_message TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_update_logs_tier_date ON update_logs(tier, completed_at DESC);

-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to relevant tables
CREATE TRIGGER update_token_launches_updated_at BEFORE UPDATE ON token_launches
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_user_trade_configs_updated_at BEFORE UPDATE ON user_trade_configs
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
