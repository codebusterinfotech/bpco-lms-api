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

  /**
   * Takes one try in one atomic step (SEC82) and returns how many tries this is, this one included.
   * The window starts with the first try. Call it BEFORE comparing a code, so requests sent at the
   * same moment each get their own number instead of all reading the same old count.
   */
  async takeTry(key: string, windowSec: number): Promise<number> {
    const n = await this.client.eval(
      `local n = redis.call('INCR', KEYS[1]) if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end return n`,
      1,
      key,
      String(windowSec),
    );
    return Number(n);
  }

  /** Gives back a try taken with takeTry (the code was right, only something else was wrong). */
  async giveBackTry(key: string): Promise<void> {
    // Only while the window is still open: a DECR on an ended window would leave a key with no end.
    await this.client.eval(`if redis.call('EXISTS', KEYS[1]) == 1 then redis.call('DECR', KEYS[1]) end return 0`, 1, key);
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

  /**
   * Read and delete in one atomic step: only one caller ever gets the value of a single-use token
   * (SEC86; a GET then a DEL let two requests sent at the same moment both read it). A script, not
   * GETDEL, so it works on any Redis version.
   */
  async getDel(key: string): Promise<string | null> {
    const value = await this.client.eval(
      `local v = redis.call('GET', KEYS[1]) if v then redis.call('DEL', KEYS[1]) end return v`,
      1,
      key,
    );
    return typeof value === 'string' ? value : null;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
