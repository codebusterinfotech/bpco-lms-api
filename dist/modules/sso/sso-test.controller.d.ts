import { SsoTestPeople, SsoTestService } from './sso-test.service';
declare class SsoTestCodeDto {
    code: string;
}
declare class SsoTestPeopleDto extends SsoTestCodeDto {
    q?: string;
    page?: number;
}
declare class SsoTestTokenDto extends SsoTestCodeDto {
    number: string;
}
export declare class SsoTestController {
    private readonly test;
    constructor(test: SsoTestService);
    people(dto: SsoTestPeopleDto): Promise<SsoTestPeople>;
    token(dto: SsoTestTokenDto): Promise<{
        url: string;
    }>;
}
export {};
