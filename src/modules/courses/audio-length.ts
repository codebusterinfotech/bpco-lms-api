// src/modules/courses/audio-length.ts
import { parseBuffer } from 'music-metadata';

/**
 * The real length of an uploaded audio file in whole seconds, or null when it cannot
 * be read. Never stops an upload: without a length the lesson only loses the check
 * against real time (SEC40).
 */
export async function audioLengthSeconds(buffer: Buffer, mimetype: string): Promise<number | null> {
  try {
    const { format } = await parseBuffer(buffer, { mimeType: mimetype, size: buffer.length }, { duration: true });
    return format.duration && format.duration > 0 ? Math.round(format.duration) : null;
  } catch {
    return null;
  }
}
