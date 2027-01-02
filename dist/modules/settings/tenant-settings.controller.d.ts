import type { Response } from 'express';
import { AccessTokenPayload } from '../auth/auth.constants';
import { TenantSettingsService } from './tenant-settings.service';
import { BrowserTimeZoneDto, UpdateTenantSettingsDto } from './dto/tenant-settings.dto';
interface MulterFile {
    buffer: Buffer;
    mimetype: string;
    size: number;
    originalname: string;
}
export declare class TenantSettingsController {
    private readonly svc;
    constructor(svc: TenantSettingsService);
    get(): Promise<import("./tenant-settings.service").SettingsDto>;
    patch(body: UpdateTenantSettingsDto, u: AccessTokenPayload): Promise<import("./tenant-settings.service").SettingsDto>;
    browserTimeZone(body: BrowserTimeZoneDto, u: AccessTokenPayload): Promise<{
        time_zone: string;
        filled: boolean;
    }>;
    uploadLogo(file: MulterFile | undefined, u: AccessTokenPayload): Promise<{
        logo_url: string;
        uploaded_at: string;
    }>;
    logo(res: Response): Promise<void>;
    removeLogo(u: AccessTokenPayload): Promise<void>;
}
export {};
