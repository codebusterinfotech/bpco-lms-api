// src/modules/courses/lesson-content.controller.ts
import { getContext } from '../../../common/context/async-context';
import { WorkspaceLimitsService } from '../../workspace/workspace-limits.service';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { CanActivate, Injectable } from '@nestjs/common';
import { extname, join } from 'path';
import { mkdirSync, writeFileSync } from 'fs';
import { randomUUID } from 'crypto';
import { PDFParse } from 'pdf-parse';
import { tooLargeMessage } from '../../../common/upload-limits';
import { LimitedUpload } from '../../../common/interceptors/limited-upload.interceptor';
import { UploadLimitsService } from '../../workspace/upload-limits.service';
import { BunnyStorageService } from '../../../common/services/bunny-storage.service';
import { BunnyStreamService } from '../../../common/services/bunny-stream.service';
import { audioLengthSeconds } from '../audio-length';
import { MEDIA_TYPES, MediaKind, mediaExtension } from '../../../common/media-file-type';
import { optimiseImage } from '../../../common/image-optimise';
import { Logger, UnprocessableEntityException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CourseAccessGuard } from '../../../common/guards/course-access.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { CourseAccess } from '../../../common/decorators/course-access.decorator';
import { LessonContentService } from '../services/lesson-content.service';
import { VideoStatusService } from '../services/video-status.service';
import {
  PutExternalLinkDto,
  PutYoutubeDto,
  UpdateTextDto,
} from '../dto/lesson-content.dto';

interface UploadedMulterFile {
  buffer: Buffer;
  originalname: string;
  size: number;
  mimetype: string;
}

// Media folders inside the storage zone (Bunny) or, in dev, under <cwd>/uploads/*.
const UPLOAD_ROOT = join(process.cwd(), 'uploads');
type MediaFolder = MediaKind | 'text-images'; // LF40: images inside text lessons
// Size caps live in common/upload-limits.ts so the API and the admin UI agree.

const TEXT_IMAGE_TYPES_MESSAGE = 'Only image files (JPG, PNG, WebP, GIF) can be added to a text lesson.'; // LF40
const GALLERY_TYPES_MESSAGE = 'Only image files (JPG, PNG, WebP, GIF) can be uploaded to a gallery.';
const VIDEO_TYPE_MESSAGE = 'Only video files can be uploaded to a video lesson.';

/**
 * LF72/LF83: the multipart video route holds the whole file in memory, so it is only for
 * a server without Bunny Stream (local). With Stream set up, videos go straight to Bunny;
 * refusing here (before the body is read) stops a 2 GB file from filling the API's memory.
 */
@Injectable()
class MultipartVideoGuard implements CanActivate {
  constructor(private readonly stream: BunnyStreamService) {}

  canActivate(): boolean {
    if (!this.stream.configured) return true;
    throw new UnprocessableEntityException({
      error: { code: 'use_direct_upload', message: 'Videos are uploaded straight to our video service. Please reload the page and try again.' },
    });
  }
}

/** The stored extension, read from the file's own bytes; a file that is not what it claims is refused (SEC52). */
function realExtension(file: UploadedMulterFile, kind: MediaKind, message: string): string {
  const ext = mediaExtension(file.buffer, kind);
  if (!ext) throw new BadRequestException({ error: { code: 'unsupported_file_type', message } });
  return ext;
}

/** Regex fallback used only if pdf-parse fails (e.g., a malformed file). */
function countPdfPagesHeuristic(buf: Buffer): number | null {
  try {
    const data = buf.toString('latin1');
    const pageObjs = data.match(/\/Type\s*\/Page\b/g);
    if (pageObjs && pageObjs.length > 0) return pageObjs.length;
    const counts = [...data.matchAll(/\/Count\s+(\d+)/g)].map((mm) => parseInt(mm[1], 10));
    if (counts.length) return Math.max(...counts);
    return null;
  } catch {
    return null;
  }
}

/** Accurate PDF page count via pdf-parse (pdf.js); regex fallback on failure. */
async function pdfPageCount(buf: Buffer): Promise<number | null> {
  try {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const info = await parser.getInfo();
      if (info?.total && info.total > 0) return info.total;
    } finally {
      await parser.destroy();
    }
  } catch {
    /* fall through to heuristic */
  }
  return countPdfPagesHeuristic(buf);
}

/** Map an audio file to the schema's allowed file_format ('mp3' | 'm4a'); null if unsupported. */
function audioFormat(originalname: string, mimetype: string): 'mp3' | 'm4a' | null {
  const ext = extname(originalname).toLowerCase();
  if (ext === '.mp3' || mimetype === 'audio/mpeg') return 'mp3';
  if (ext === '.m4a' || /audio\/(mp4|x-m4a|aac)/.test(mimetype)) return 'm4a';
  return null;
}

@ApiTags('lesson-content')
@ApiCookieAuth('elevity_auth')
@ApiBearerAuth()
@Controller('admin/lessons')
@UseGuards(JwtAuthGuard, RolesGuard, CourseAccessGuard)
@Roles('tenant_admin', 'instructor')
export class LessonContentController {
  private readonly logger = new Logger(LessonContentController.name);

  constructor(
    private readonly svc: LessonContentService,
    private readonly bunny: BunnyStorageService,
    private readonly stream: BunnyStreamService,
    private readonly limits: WorkspaceLimitsService,
    private readonly videoStatus: VideoStatusService,
    private readonly uploadLimits: UploadLimitsService,
  ) {}

  /**
   * LF72: a direct upload goes from the browser to Bunny, so the size and type the
   * browser declares are checked here first (VideoSizeService checks the real size
   * once Bunny has it). `contentType` is only checked when sent (finalize does not send it).
   */
  private async assertVideoFits(sizeBytes: unknown, contentType?: unknown): Promise<number> {
    const size = Number(sizeBytes);
    if (!Number.isFinite(size) || size <= 0) {
      throw new BadRequestException({
        error: { code: 'size_required', message: "The video's size is missing. Please choose the file again." },
      });
    }
    if (contentType !== undefined && !(typeof contentType === 'string' && /^video\//.test(contentType))) {
      throw new BadRequestException({ error: { code: 'unsupported_file_type', message: VIDEO_TYPE_MESSAGE } });
    }
    const max = await this.uploadLimits.bytes('video');
    if (size > max) {
      throw new BadRequestException({ error: { code: 'file_too_large', message: tooLargeMessage(size, max, 'This video') } });
    }
    return size;
  }

  /**
   * Persist an uploaded file to Bunny Storage (served via its CDN) when
   * configured; otherwise fall back to the local /uploads pipeline. Returns the
   * public URL and the storage key.
   */
  /** After a saved upload: the 90% storage email (BP-1.8), without delaying the answer. */
  private async afterStore<T>(saving: Promise<T>): Promise<T> {
    const saved = await saving;
    void this.limits.checkWarning('storage');
    return saved;
  }

  private async storeUpload(
    file: UploadedMulterFile,
    folder: MediaFolder,
    ext: string,
    body: Buffer = file.buffer, // LF67: pictures pass their optimised WebP here
  ): Promise<{ url: string; key: string }> {
    // Under the workspace (BP-1.10): /media/ serves t/<id>/… only to that workspace.
    // The extension and type come from the bytes (realExtension), never the browser (SEC52).
    const key = `t/${getContext().tenantId}/${folder}/${randomUUID()}${ext}`;
    if (this.bunny.configured) {
      const obj = await this.bunny.upload(key, body, MEDIA_TYPES[ext]);
      return { url: obj.url, key: obj.key };
    }
    const dir = join(UPLOAD_ROOT, 't', getContext().tenantId!, folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(UPLOAD_ROOT, key), body);
    return { url: `/uploads/${key}`, key };
  }

  // ---- text -----------------------------------------------------------------

  @Get(':id/text')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get text lesson content' })
  getText(@Param('id') id: string) {
    return this.svc.getText(id);
  }

  /** LF40: upload one image to place inside a text lesson; returns a link the editor can show. */
  @Post(':id/text/images')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload an image for a text lesson' })
  @UseInterceptors(
    LimitedUpload('galleryImage', {
      label: 'This image',
      accept: (mt) => /^image\//.test(mt) && mt !== 'image/svg+xml', // SVG can carry script (SEC52)
      typeMessage: TEXT_IMAGE_TYPES_MESSAGE,
    }),
  )
  async uploadTextImage(@Param('id') id: string, @UploadedFile() file?: UploadedMulterFile) {
    if (!file) {
      throw new BadRequestException({ error: { code: 'no_file', message: 'No image file was provided.' } });
    }
    realExtension(file, 'gallery', TEXT_IMAGE_TYPES_MESSAGE); // same image types as a gallery
    const webp = await optimiseImage(file.buffer, 'textImage'); // LF67: only the WebP is kept
    await this.limits.assertRoomForBytes(webp.length); // BP-1.8
    const { url } = await this.storeUpload(file, 'text-images', '.webp', webp);
    return this.afterStore(this.svc.addTextImage(id, { url, sizeBytes: webp.length }));
  }

  @Patch(':id/text')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update text lesson content (autosave)' })
  updateText(@Param('id') id: string, @Body() dto: UpdateTextDto) {
    return this.svc.updateText(id, dto);
  }

  // ---- youtube --------------------------------------------------------------

  @Get(':id/youtube')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get YouTube lesson content' })
  getYoutube(@Param('id') id: string) {
    return this.svc.getYoutube(id);
  }

  @Put(':id/youtube')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Create or replace YouTube lesson content' })
  putYoutube(@Param('id') id: string, @Body() dto: PutYoutubeDto) {
    return this.svc.putYoutube(id, dto);
  }

  // ---- external link --------------------------------------------------------

  @Get(':id/external-link')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get external-link lesson content' })
  getExternalLink(@Param('id') id: string) {
    return this.svc.getExternalLink(id);
  }

  @Put(':id/external-link')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Create or replace external-link lesson content' })
  putExternalLink(@Param('id') id: string, @Body() dto: PutExternalLinkDto) {
    return this.svc.putExternalLink(id, dto);
  }

  // ---- video ----------------------------------------------------------------
  // Dev media pipeline: file is stored on local disk under /uploads/videos and
  // served at /uploads/videos/*. The Bunny Stream pipeline replaces this later.

  @Get(':id/video')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get video lesson content' })
  async getVideo(@Param('id') id: string) {
    return this.signBunnyVideo(await this.svc.getVideo(id));
  }

  /** Replace a Bunny video's stored embed ref with a freshly signed playback URL. */
  private signBunnyVideo<T extends { video_provider?: string; video_url?: string } | null>(v: T): T {
    if (v && v.video_provider === 'bunny' && v.video_url && this.stream.configured) {
      v.video_url = this.stream.signedEmbedUrl(this.stream.videoIdFromUrl(v.video_url));
    }
    return v;
  }

  @Post(':id/video')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a video file for a video lesson' })
  @UseGuards(MultipartVideoGuard) // runs before the upload is read
  @UseInterceptors(
    LimitedUpload('video', {
      label: 'This video',
      accept: (mt) => /^video\//.test(mt),
      typeMessage: VIDEO_TYPE_MESSAGE,
    }),
  )
  async uploadVideo(@Param('id') id: string, @UploadedFile() file?: UploadedMulterFile) {
    if (!file) {
      throw new BadRequestException({
        error: { code: 'no_file', message: 'No video file was provided (must be a video/* type).' },
      });
    }
    const ext = realExtension(file, 'videos', 'Only video files can be uploaded to a video lesson.');
    await this.limits.assertRoomForBytes(file.size); // BP-1.8
    const { url } = await this.storeUpload(file, 'videos', ext);
    return this.afterStore(this.svc.setVideo(id, {
      url,
      sizeBytes: file.size,
      provider: this.bunny.configured ? 'bunny' : 'local',
    }));
  }

  @Patch(':id/video')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update video lesson options (min watch %)' })
  updateVideo(@Param('id') id: string, @Body() dto: { min_watch_percent: number }) {
    return this.svc.updateVideo(id, Number(dto.min_watch_percent));
  }

  @Post(':id/video/tus-ticket')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Create a Bunny Stream video + signed TUS ticket for direct browser upload' })
  async videoTusTicket(@Param('id') id: string, @Body() dto: { size_bytes?: number; content_type?: string } = {}) {
    // BP-1.8, LF72: the browser uploads straight to Bunny, so check what it declares first.
    const size = await this.assertVideoFits(dto?.size_bytes, dto?.content_type);
    await this.limits.assertRoomForBytes(size);
    if (!this.stream.configured) {
      throw new UnprocessableEntityException({
        error: { code: 'stream_not_configured', message: 'Video upload is not available right now. Please try again later.' },
      });
    }
    // ensures the lesson exists and is a mutable video lesson before creating the remote video
    await this.svc.assertVideoUploadable(id);
    const ticket = await this.stream.createTusTicket(`Lesson ${id}`);
    await this.svc.recordVideoTicket(id, ticket.video_id); // finalize accepts only this video (SEC43)
    return ticket;
  }

  @Post(':id/video/finalize')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Persist a Bunny Stream video after the direct upload completes' })
  async finalizeVideo(@Param('id') id: string, @Body() dto: { video_id: string; size_bytes?: number }) {
    const size = await this.assertVideoFits(dto.size_bytes); // LF72
    await this.limits.assertRoomForBytes(size); // BP-1.8
    const saved = await this.svc.setVideo(id, {
      url: this.stream.embedUrl(String(dto.video_id)),
      sizeBytes: size,
      provider: 'bunny',
      stream: { videoId: dto.video_id }, // checked against this lesson's upload tickets (SEC43)
    });
    void this.limits.checkWarning('storage'); // 90% email (BP-1.8)
    return this.signBunnyVideo(saved);
  }

  @Get(':id/video/encode-status')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Poll Bunny Stream transcode progress for a video lesson' })
  async videoEncodeStatus(@Param('id') id: string) {
    const v = await this.svc.getVideo(id);
    const ref = v?.video_url ?? '';
    // Only Bunny Stream videos transcode; anything else is immediately playable.
    if (!v || v.video_provider !== 'bunny' || !ref || !this.stream.configured) {
      return { encoding: false, progress: 100, state: 'ready' as const };
    }
    const guid = (ref.split('/').filter(Boolean).pop() ?? '').split('?')[0];
    // LF36: Bunny statuses 0 Created, 1 Uploaded (waiting in Bunny's queue), 2 Processing,
    // 3 Transcoding, 4 Finished, 5 Error, 6 Upload failed, 7 and 8 playable (JIT).
    let s: { status: number; encodeProgress: number; length: number };
    try {
      s = await this.stream.getStatus(guid);
    } catch (err) {
      // A failed check is its own state, never "processing 0%", and it is logged so the
      // reason can be read on the server (LF36: a failing call looked like slow encoding).
      this.logger.warn(`Bunny encode status check failed for video ${guid} (lesson ${id}): ${(err as Error)?.message ?? err}`);
      return { encoding: true, progress: 0, state: 'check_failed' as const };
    }
    const error = s.status === 5 || s.status === 6;
    const done = s.status >= 4 && !error;
    // LF71: save what Bunny said; once ready this also saves the real length and size (SEC40, SEC62).
    await this.videoStatus.saveFromCheck(id, guid, s);
    if (done && !v.size_confirmed) void this.limits.checkWarning('storage'); // 90% email on the real size
    const state = error ? 'error' : done ? 'ready' : s.status <= 1 ? 'queued' : 'processing';
    return {
      encoding: !done && !error,
      progress: done ? 100 : error ? 0 : (s.encodeProgress ?? 0),
      state: state as 'queued' | 'processing' | 'ready' | 'error',
    };
  }

  // ---- audio ----------------------------------------------------------------

  @Get(':id/audio')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get audio lesson content' })
  getAudio(@Param('id') id: string) {
    return this.svc.getAudio(id);
  }

  @Post(':id/audio')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload an audio file (mp3 or m4a) for an audio lesson' })
  @UseInterceptors(
    LimitedUpload('audio', {
      label: 'This audio file',
      accept: (mt) => /^audio\//.test(mt),
      typeMessage: 'Only audio files (MP3 or M4A) can be uploaded to an audio lesson.',
    }),
  )
  async uploadAudio(@Param('id') id: string, @UploadedFile() file?: UploadedMulterFile) {
    if (!file) {
      throw new BadRequestException({
        error: { code: 'no_file', message: 'No audio file was provided.' },
      });
    }
    const format = audioFormat(file.originalname, file.mimetype);
    if (!format) {
      throw new BadRequestException({
        error: { code: 'unsupported_audio', message: 'Only MP3 and M4A audio files are supported.' },
      });
    }
    const ext = realExtension(file, 'audio', 'Only MP3 and M4A audio files are supported.');
    await this.limits.assertRoomForBytes(file.size); // BP-1.8
    const durationSeconds = await audioLengthSeconds(file.buffer, file.mimetype);
    const { url } = await this.storeUpload(file, 'audio', ext);
    return this.afterStore(this.svc.setAudio(id, {
      url,
      fileName: file.originalname,
      sizeBytes: file.size,
      format,
      durationSeconds,
    }));
  }

  @Patch(':id/audio')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update audio lesson options (min listen %, thumbnail)' })
  updateAudio(
    @Param('id') id: string,
    @Body() dto: { min_listen_percent?: number; thumbnail_url?: string | null },
  ) {
    return this.svc.updateAudio(id, {
      minListenPercent:
        dto.min_listen_percent === undefined ? undefined : Number(dto.min_listen_percent),
      thumbnailUrl: dto.thumbnail_url,
    });
  }

  // ---- pdf ------------------------------------------------------------------

  @Get(':id/pdf')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get PDF lesson content' })
  getPdf(@Param('id') id: string) {
    return this.svc.getPdf(id);
  }

  @Post(':id/pdf')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a PDF file for a PDF lesson' })
  @UseInterceptors(
    LimitedUpload('pdf', {
      label: 'This PDF',
      accept: (mt) => mt === 'application/pdf',
      typeMessage: 'Only PDF files can be uploaded to a PDF lesson.',
    }),
  )
  async uploadPdf(@Param('id') id: string, @UploadedFile() file?: UploadedMulterFile) {
    if (!file) {
      throw new BadRequestException({
        error: { code: 'no_file', message: 'No PDF file was provided.' },
      });
    }
    const ext = realExtension(file, 'pdf', 'Only PDF files can be uploaded to a PDF lesson.');
    const pageCount = await pdfPageCount(file.buffer);
    await this.limits.assertRoomForBytes(file.size); // BP-1.8
    const { url } = await this.storeUpload(file, 'pdf', ext);
    return this.afterStore(this.svc.setPdf(id, {
      url,
      fileName: file.originalname,
      sizeBytes: file.size,
      pageCount,
    }));
  }

  @Patch(':id/pdf')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update PDF lesson options' })
  updatePdf(
    @Param('id') id: string,
    @Body() dto: { auto_complete_on_last_page: boolean; min_pages_read?: number | null },
  ) {
    const minPagesRead =
      dto.min_pages_read === undefined
        ? undefined
        : dto.min_pages_read === null
          ? null
          : Math.max(1, Math.floor(Number(dto.min_pages_read)) || 1);
    return this.svc.updatePdf(id, !!dto.auto_complete_on_last_page, minPagesRead);
  }

  // ---- image gallery --------------------------------------------------------

  @Get(':id/gallery')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Get image-gallery lesson content' })
  getGallery(@Param('id') id: string) {
    return this.svc.getGallery(id);
  }

  @Post(':id/gallery')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload one or more images to a gallery lesson' })
  @UseInterceptors(
    LimitedUpload('galleryImage', {
      label: 'Each gallery image',
      multiple: true,
      accept: (mt) => /^image\//.test(mt) && mt !== 'image/svg+xml', // SVG can carry script (SEC52)
      typeMessage: GALLERY_TYPES_MESSAGE,
    }),
  )
  async uploadGallery(@Param('id') id: string, @UploadedFiles() files?: UploadedMulterFile[]) {
    if (!files?.length) {
      throw new BadRequestException({
        error: { code: 'no_file', message: 'No image files were provided.' },
      });
    }
    // Every file is checked before any is stored, so one bad file stores nothing.
    files.forEach((f) => realExtension(f, 'gallery', GALLERY_TYPES_MESSAGE));
    // LF67: each picture becomes an optimised WebP (one at a time, to keep memory low);
    // an unreadable one stops the upload before anything is stored.
    const webps: Buffer[] = [];
    for (const f of files) webps.push(await optimiseImage(f.buffer, 'gallery'));
    await this.limits.assertRoomForBytes(webps.reduce((sum, w) => sum + w.length, 0)); // BP-1.8
    const stored = [];
    for (const [i, f] of files.entries()) {
      const { url } = await this.storeUpload(f, 'gallery', '.webp', webps[i]);
      stored.push({ url, fileName: f.originalname, sizeBytes: webps[i].length });
    }
    return this.afterStore(this.svc.addGalleryImages(id, stored));
  }

  @Patch(':id/gallery')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Reorder gallery images or set the completion rule' })
  updateGallery(
    @Param('id') id: string,
    @Body() dto: { order?: string[]; min_images_viewed?: number | null },
  ) {
    if (Array.isArray(dto.order)) return this.svc.reorderGallery(id, dto.order);
    const minImagesViewed =
      dto.min_images_viewed === undefined
        ? undefined
        : dto.min_images_viewed === null
          ? null
          : Math.max(1, Math.floor(Number(dto.min_images_viewed)) || 1);
    return this.svc.setGalleryMinImages(id, minImagesViewed);
  }

  @Patch(':id/gallery/:imageId')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Update a gallery image caption' })
  updateGalleryImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Body() dto: { caption: string | null },
  ) {
    return this.svc.updateGalleryImage(id, imageId, dto.caption ?? null);
  }

  @Delete(':id/gallery/:imageId')
  @CourseAccess({ source: 'lesson', param: 'id' })
  @ApiOperation({ summary: 'Remove an image from a gallery lesson' })
  removeGalleryImage(@Param('id') id: string, @Param('imageId') imageId: string) {
    return this.svc.removeGalleryImage(id, imageId);
  }
}
