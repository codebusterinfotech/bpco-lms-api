import { Request, Response } from 'express';
import { AuthService } from '../services/auth.service';
import { LoginDto } from '../dto/login.dto';
import { ForgotPasswordDto } from '../dto/forgot-password.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { ExchangeTokenDto } from '../dto/exchange-token.dto';
export declare class AuthController {
    private readonly auth;
    constructor(auth: AuthService);
    login(dto: LoginDto, req: Request, res: Response): Promise<import("../services/auth.service").LoginResult>;
    refresh(req: Request, res: Response): Promise<{
        user: import("../services/auth.service").AuthUser;
    }>;
    logout(req: Request, res: Response): Promise<void>;
    logoutAll(res: Response): Promise<void>;
    exchange(dto: ExchangeTokenDto, req: Request, res: Response): Promise<import("../services/auth.service").LoginResult>;
    forgotPassword(dto: ForgotPasswordDto): Promise<{
        message: string;
    }>;
    resetPassword(dto: ResetPasswordDto): Promise<{
        message: string;
    }>;
}
