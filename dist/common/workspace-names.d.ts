import { EntityManager } from 'typeorm';
export declare const NAME_MIN = 3;
export declare const NAME_MAX = 30;
export declare const SYSTEM_NAMES: string[];
export declare const EXTRA_RESERVED_NAMES: string[];
export declare const TECH_RESERVED_NAMES: string[];
export declare const BRAND_NAMES: string[];
export declare const ABUSE_BRANDS: string[];
export declare const OFFENSIVE_WORDS: Array<{
    word: string;
    anywhere: boolean;
}>;
export declare function supportEmail(): string;
export type NameProblem = 'TOO_SHORT' | 'TOO_LONG' | 'BAD_FORMAT' | 'RESERVED' | 'TAKEN';
export type NameCheck = {
    ok: true;
    name: string;
} | {
    ok: false;
    name: string;
    code: NameProblem;
    message: string;
};
export declare const normaliseName: (raw: string) => string;
export declare function formatProblem(raw: string): NameCheck;
export declare const schemaNameFor: (name: string) => string;
export declare function checkWorkspaceName(m: EntityManager, raw: string): Promise<NameCheck>;
