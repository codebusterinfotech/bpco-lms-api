export declare function resetSecretBoxKey(): void;
export declare function encryptSecret(plaintext: string): string;
export declare function decryptSecret(payload: string): string;
export declare function decryptSecretSafe(payload: string | null | undefined, fallback?: string): string;
