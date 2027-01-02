import { UnauthorizedException } from '@nestjs/common';
import { Identity } from '../../entities/public/identity.entity';
import { IdentityService } from '../../database/identity/identity.service';
import { PasswordService } from './services/password.service';
export declare function currentPasswordWrong(): UnauthorizedException;
export declare function assertCurrentPassword(identities: IdentityService, passwords: PasswordService, identity: Identity, password: string): Promise<void>;
