import { NestInterceptor, Type } from '@nestjs/common';
import { UploadKind } from '../upload-limits';
export declare function LimitedUpload(kind: UploadKind, opts: {
    label: string;
    accept: (mimetype: string) => boolean;
    typeMessage: string;
    multiple?: boolean;
}): Type<NestInterceptor>;
