// src/common/services/redis.service.ts
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';

/**
 * Thin ioredis wrapper for short-lived auth tokens (exchange / picker) and the
 * OAuth flow. Tokens are opaque random strings stored with a TTL and consumed
 * single-use via getDel (implementation-notes.md §7). NOT JWTs — never decoded.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis({
      host: process.env.REDIS_HOST,
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
      password: process.env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: null,
    });
  }

  /** Store a value with a TTL (seconds). */
  async setEx(key: string, value: string, ttlSec: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSec);
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async del(key: string): Promise<void> {
    await this.client.del(key);
  }

  /** Atomic increment; returns the new value. Used by fixed-window rate limiters. */
  async incr(key: string): Promise<number> {
    return this.client.incr(key);
  }

  /** Sets the key only if it doesn't exist yet (atomic). True = this caller claimed it. */
  async setIfAbsent(key: string, ttlSec: number): Promise<boolean> {
    return (await this.client.set(key, '1', 'EX', ttlSec, 'NX')) === 'OK';
  }

  /** Seconds left on a key (-1 no TTL, -2 missing). */
  async ttl(key: string): Promise<number> {
    return this.client.ttl(key);
  }

  /** Set a TTL (seconds) on an existing key. */
  async expire(key: string, ttlSec: number): Promise<void> {
    await this.client.expire(key, ttlSec);
  }

  /** Round trip to Redis; used by the health check (BP-8.5). */
  async ping(): Promise<string> {
    return this.client.ping();
  }

  /** Read and delete atomically-enough for single-use token semantics. */
  async getDel(key: string): Promise<string | null> {
    const value = await this.client.get(key);
    if (value !== null) await this.client.del(key);
    return value;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
