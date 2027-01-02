import { AccessTokenPayload } from '../auth/auth.constants';
import { UsersService } from './users.service';
export declare class MeController {
    private readonly users;
    constructor(users: UsersService);
    me(user: AccessTokenPayload): Promise<import("./users.service").MeResponse>;
}
