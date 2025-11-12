import express from 'express';
import config from './config';
import db from './db';
import { redis } from './services/redis';
import { schedulerService } from './services/scheduler';
import { clankerMonitor } from './services/clanker-monitor';
import routes from './api/routes';

const app = express();

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Request logging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});

// Routes
app.use('/api', routes);

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    name: 'APEConfidence API',
    version: '1.0.0',
    description: 'APE-in with confidence - Token launch analysis powered by Farcaster reputation',
    endpoints: {
      health: 'GET /api/health',
      score: 'GET /api/score/:fid',
      topScores: 'GET /api/scores/top?limit=100',
      launches: 'GET /api/launches?limit=50&minConfidence=70',
      launchDetails: 'GET /api/launch/:tokenAddress',
      launchesByFid: 'GET /api/launches/fid/:fid',
      profile: 'GET /api/profile/:fid',
      tradeConfig: 'GET /api/trade-config/:userId',
      updateTradeConfig: 'POST /api/trade-config',
      stats: 'GET /api/stats',
    },
    documentation: 'https://github.com/yourusername/ape-confidence',
  });
});

// Error handling
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: config.LOG_LEVEL === 'debug' ? err.message : undefined,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

/**
 * Graceful shutdown
 */
async function shutdown() {
  console.log('\n🛑 Shutting down gracefully...');

  try {
    // Stop services
    clankerMonitor.stop();
    schedulerService.stop();

    // Close connections
    await redis.disconnect();
    await db.close();

    console.log('✅ Shutdown complete');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error during shutdown:', error);
    process.exit(1);
  }
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

/**
 * Start the application
 */
async function start() {
  try {
    console.log('🚀 Starting APEConfidence...\n');

    // Check database connection
    console.log('📊 Connecting to database...');
    const dbHealthy = await db.healthCheck();
    if (!dbHealthy) {
      throw new Error('Database connection failed');
    }
    console.log('✅ Database connected\n');

    // Connect to Redis
    console.log('🔴 Connecting to Redis...');
    await redis.connect();
    console.log('✅ Redis connected\n');

    // Initialize scheduler
    console.log('⏰ Initializing scheduler...');
    await schedulerService.initialize();
    console.log('✅ Scheduler initialized\n');

    // Start Clanker monitor
    console.log('👀 Starting Clanker monitor...');
    await clankerMonitor.start();
    console.log('✅ Clanker monitor started\n');

    // Start API server
    app.listen(config.PORT, () => {
      console.log('🎉 APEConfidence is running!\n');
      console.log(`📡 API server: http://localhost:${config.PORT}`);
      console.log(`📚 Documentation: http://localhost:${config.PORT}\n`);

      console.log('🔧 Configuration:');
      console.log(`  - Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`  - Auto-trading: ${config.ENABLE_AUTO_TRADING ? 'ENABLED' : 'DISABLED'}`);
      console.log(`  - WebSocket: ${config.ENABLE_WEBSOCKET ? 'ENABLED' : 'DISABLED'}`);
      console.log(`  - Log level: ${config.LOG_LEVEL}\n`);

      console.log('💡 Tip: Run the initialization script to populate FID data:');
      console.log('   npm run initialize\n');
    });
  } catch (error) {
    console.error('❌ Failed to start application:', error);
    process.exit(1);
  }
}

// Start the application
start();

export default app;
