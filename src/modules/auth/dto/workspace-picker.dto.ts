// src/modules/auth/dto/workspace-picker.dto.ts
import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID } from 'class-validator';

export class WorkspacePickerDto {
  @ApiProperty({ description: 'Picker token from /auth/central-login (multiTenant)' })
  @IsString()
  pickerToken: string;

  @ApiProperty({ description: 'The tenant the user selected', format: 'uuid' })
  @IsUUID()
  tenantId: string;
}
