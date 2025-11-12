import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),

  // Redis
  REDIS_URL: z.string().url(),

  // Farcaster
  NEYNAR_API_KEY: z.string().min(1),
  FARCASTER_HUB_URL: z.string().url().optional(),

  // Base Chain
  BASE_RPC_URL: z.string().url(),
  CLANKER_FACTORY_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  PRIVATE_KEY: z.string().optional(),

  // API
  PORT: z.string().transform(Number).default('3000'),
  API_SECRET: z.string().min(1),

  // Monitoring
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ENABLE_WEBSOCKET: z.string().transform(val => val === 'true').default('true'),

  // Trading
  ENABLE_AUTO_TRADING: z.string().transform(val => val === 'true').default('false'),
  DEFAULT_TRADE_AMOUNT: z.string().transform(Number).default('0.01'),
  MAX_SLIPPAGE: z.string().transform(Number).default('5'),
});

export type Config = z.infer<typeof envSchema>;

let config: Config;

try {
  config = envSchema.parse(process.env);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error('❌ Invalid environment variables:');
    error.errors.forEach((err) => {
      console.error(`  - ${err.path.join('.')}: ${err.message}`);
    });
    process.exit(1);
  }
  throw error;
}

export default config;
