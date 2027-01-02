export declare class SavePositionDto {
    time_spent_delta_seconds?: number | null;
    position_seconds?: number | null;
    max_seen_seconds?: number | null;
    played_seconds?: number | null;
    last_page?: number | null;
    max_page_reached?: number | null;
    position?: number | null;
    max_seen?: number | null;
    max_percent?: number | null;
    scrolled_to_bottom?: boolean;
    link_opened_at?: string;
    link_confirmed?: boolean;
}
export declare class QuizAnswerDto {
    question_id: string;
    selected_option_ids: string[];
}
export declare class SaveAnswersDto {
    answers: QuizAnswerDto[];
}
export declare class FlagQuestionDto {
    question_id: string;
    flagged: boolean;
}
