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

/** POST /auth/picker-options (BP-2.4): the picker token from the Google return. */
export class PickerOptionsDto {
  @ApiProperty({ description: 'Picker token from /login?picker= after Google sign-in' })
  @IsString()
  pickerToken: string;
}
