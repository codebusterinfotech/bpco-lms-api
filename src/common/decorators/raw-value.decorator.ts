// src/common/decorators/raw-value.decorator.ts
import { Transform } from 'class-transformer';

/**
 * OP140: keeps the value exactly as the client sent it. The global ValidationPipe converts
 * values to the declared type first (`enableImplicitConversion`), so without this "yes" would
 * pass as `true` and 42 as "42". Put it on yes/no and text fields that must arrive as such.
 */
export const RawValue = (): PropertyDecorator => Transform(({ obj, key }) => (obj as Record<string, unknown>)[key]);
