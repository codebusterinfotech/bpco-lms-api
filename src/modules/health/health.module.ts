// src/modules/health/health.module.ts
import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { RedisService } from '../../common/services/redis.service';

@Module({ controllers: [HealthController], providers: [RedisService] })
export class HealthModule {}
