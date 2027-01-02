import { EntityManager } from 'typeorm';
export declare class CertificateIdService {
    next(m: EntityManager, year?: number): Promise<string>;
    protected randomCode(): string;
}
