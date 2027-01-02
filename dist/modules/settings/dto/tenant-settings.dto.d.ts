import { QuizSettingsDto } from '../../courses/dto/quiz.dto';
export declare class UpdateTenantSettingsDto {
    allow_lesson_delete_with_progress?: boolean;
    require_admin_2fa?: boolean;
    bunny_video_delete_after_days?: number;
    quiz_defaults?: QuizSettingsDto;
    time_zone?: string;
}
export declare class BrowserTimeZoneDto {
    time_zone: string;
}
