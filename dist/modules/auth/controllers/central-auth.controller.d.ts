import type { Request } from 'express';
import { CentralAuthService } from '../services/central-auth.service';
import { CentralLoginDto } from '../dto/central-login.dto';
import { WorkspacePickerDto, PickerOptionsDto } from '../dto/workspace-picker.dto';
export declare class CentralAuthController {
    private readonly central;
    constructor(central: CentralAuthService);
    centralLogin(dto: CentralLoginDto, req: Request): Promise<import("../services/central-auth.service").CentralLoginSingle | import("../services/central-auth.service").CentralLoginMulti>;
    workspacePicker(dto: WorkspacePickerDto): Promise<{
        exchangeToken: string;
        subdomain: string;
    }>;
    pickerOptions(dto: PickerOptionsDto): Promise<{
        tenants: Record<string, unknown>[];
    }>;
}
