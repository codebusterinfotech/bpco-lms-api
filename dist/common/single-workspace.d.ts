import { CanActivate } from '@nestjs/common';
export declare function singleWorkspace(): string | null;
export declare function singleSiteUrl(): string | null;
export declare class MultiWorkspaceOnlyGuard implements CanActivate {
    canActivate(): boolean;
}
