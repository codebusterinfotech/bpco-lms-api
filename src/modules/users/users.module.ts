// src/modules/users/users.module.ts
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MeController } from './me.controller';
import { UsersService } from './users.service';

@Module({
  imports: [AuthModule], // provides JwtAuthGuard + its deps
  controllers: [MeController],
  providers: [UsersService],
})
export class UsersModule {}
