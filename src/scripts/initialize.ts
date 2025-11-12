#!/usr/bin/env node
/**
 * Initialization script to populate the database with top Farcaster users
 * and calculate initial APEConfidence scores
 */

import db from '../db';
import { redis } from '../services/redis';
import { schedulerService } from '../services/scheduler';

async function initialize() {
  console.log('🚀 APEConfidence Initialization Script\n');
  console.log('This will:');
  console.log('  1. Fetch top 10K Farcaster users');
  console.log('  2. Assign them to tiers (TOP_500, TOP_1K, etc.)');
  console.log('  3. Calculate initial APEConfidence scores');
  console.log('  4. Set up the database for scheduled updates\n');

  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  readline.question('Continue? (yes/no): ', async (answer: string) => {
    readline.close();

    if (answer.toLowerCase() !== 'yes' && answer.toLowerCase() !== 'y') {
      console.log('Initialization cancelled');
      process.exit(0);
    }

    try {
      console.log('\n📊 Connecting to services...');

      // Check database
      const dbHealthy = await db.healthCheck();
      if (!dbHealthy) {
        throw new Error('Database connection failed');
      }
      console.log('  ✓ Database connected');

      // Connect to Redis
      await redis.connect();
      console.log('  ✓ Redis connected\n');

      // Initialize FIDs
      console.log('🔄 Initializing FID database (this may take 10-15 minutes)...\n');
      await schedulerService.initializeFIDs();

      console.log('\n✅ Initialization complete!');
      console.log('\nYou can now start the APEConfidence server with:');
      console.log('  npm run dev\n');

      // Cleanup
      await redis.disconnect();
      await db.close();

      process.exit(0);
    } catch (error) {
      console.error('\n❌ Initialization failed:', error);

      // Cleanup
      try {
        await redis.disconnect();
        await db.close();
      } catch {}

      process.exit(1);
    }
  });
}

initialize();
