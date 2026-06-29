// src/modules/org/profile.controller.ts
import {
  Body,
  Controller,
  HttpCode,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AccessTokenPayload } from '../../auth/auth.constants';
import { ProfileService } from '../services/profile.service';
import { ChangePasswordDto, UpdateMeDto } from '../dto/profile.dto';

@ApiTags('me')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('me')
@UseGuards(JwtAuthGuard)
export class ProfileController {
  constructor(private readonly svc: ProfileService) {}

  @Patch()
  @ApiOperation({ summary: 'Update own editable profile fields' })
  updateMe(@Body() dto: UpdateMeDto) {
    return this.svc.updateMe(dto);
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Change own password (revokes other sessions)' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: AccessTokenPayload,
  ): Promise<void> {
    await this.svc.changePassword(dto, user.jti);
  }
}
