import { createClient, RedisClientType } from 'redis';
import config from '../config';

class RedisService {
  private client: RedisClientType;
  private isConnected: boolean = false;

  constructor() {
    this.client = createClient({
      url: config.REDIS_URL,
    });

    this.client.on('error', (err) => {
      console.error('Redis Client Error:', err);
    });

    this.client.on('connect', () => {
      console.log('✅ Redis connected');
      this.isConnected = true;
    });

    this.client.on('disconnect', () => {
      console.log('⚠️ Redis disconnected');
      this.isConnected = false;
    });
  }

  async connect(): Promise<void> {
    if (!this.isConnected) {
      await this.client.connect();
    }
  }

  async disconnect(): Promise<void> {
    if (this.isConnected) {
      await this.client.disconnect();
    }
  }

  // Cache APEConfidence scores
  async cacheScore(fid: number, score: number, ttl: number = 3600): Promise<void> {
    await this.client.setEx(`score:${fid}`, ttl, score.toString());
  }

  async getScore(fid: number): Promise<number | null> {
    const score = await this.client.get(`score:${fid}`);
    return score ? parseFloat(score) : null;
  }

  // Cache FID profile data
  async cacheProfile(fid: number, profile: any, ttl: number = 1800): Promise<void> {
    await this.client.setEx(`profile:${fid}`, ttl, JSON.stringify(profile));
  }

  async getProfile(fid: number): Promise<any | null> {
    const profile = await this.client.get(`profile:${fid}`);
    return profile ? JSON.parse(profile) : null;
  }

  // Cache token launch data
  async cacheTokenLaunch(tokenAddress: string, data: any, ttl: number = 600): Promise<void> {
    await this.client.setEx(`token:${tokenAddress}`, ttl, JSON.stringify(data));
  }

  async getTokenLaunch(tokenAddress: string): Promise<any | null> {
    const data = await this.client.get(`token:${tokenAddress}`);
    return data ? JSON.parse(data) : null;
  }

  // Rate limiting
  async checkRateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const current = await this.client.incr(`ratelimit:${key}`);

    if (current === 1) {
      await this.client.expire(`ratelimit:${key}`, windowSeconds);
    }

    return current <= limit;
  }

  // Generic cache methods
  async set(key: string, value: any, ttl?: number): Promise<void> {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (ttl) {
      await this.client.setEx(key, ttl, serialized);
    } else {
      await this.client.set(key, serialized);
    }
  }

  async get<T = any>(key: string): Promise<T | null> {
    const value = await this.client.get(key);
    if (!value) return null;

    try {
      return JSON.parse(value) as T;
    } catch {
      return value as T;
    }
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.client.exists(key)) === 1;
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.client.ping();
      return true;
    } catch {
      return false;
    }
  }
}

export const redis = new RedisService();
export default redis;
