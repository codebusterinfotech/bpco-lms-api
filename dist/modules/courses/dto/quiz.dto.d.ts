export declare class QuizSettingsDto {
    pass_mark_percent?: number;
    randomise_question_order?: boolean;
    randomise_option_order?: boolean;
    max_attempts?: number | null;
    cooldown_hours?: number | null;
    time_limit_minutes?: number | null;
    show_correct_answers?: string;
    show_explanations?: boolean;
    questions_per_screen?: string;
    allow_retake_after_pass?: boolean;
}
export declare class UpdateQuizDto extends QuizSettingsDto {
    title?: string;
    instructions?: string | null;
}
export declare class QuestionOptionDto {
    id?: string;
    option_text: string;
    is_correct?: boolean;
}
export declare class UpsertQuestionDto {
    question_type: string;
    question_text: string;
    explanation?: string | null;
    points?: number;
    partial_credit_enabled?: boolean;
    options?: QuestionOptionDto[];
}
export declare class ReorderQuestionsDto {
    order: string[];
}
