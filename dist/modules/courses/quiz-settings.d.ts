import { EntityManager } from 'typeorm';
import { Quiz } from '../../entities/tenant/quiz.entity';
export interface QuizSettings {
    pass_mark_percent: number;
    max_attempts: number | null;
    cooldown_hours: number | null;
    time_limit_minutes: number | null;
    questions_per_screen: 'one' | 'all';
    show_correct_answers: 'always' | 'never' | 'only_after_pass';
    show_explanations: boolean;
    randomise_question_order: boolean;
    randomise_option_order: boolean;
    allow_retake_after_pass: boolean;
}
export declare const QUIZ_SETTING_KEYS: readonly ["pass_mark_percent", "max_attempts", "cooldown_hours", "time_limit_minutes", "questions_per_screen", "show_correct_answers", "show_explanations", "randomise_question_order", "randomise_option_order", "allow_retake_after_pass"];
export declare const BUILT_IN_QUIZ_DEFAULTS: QuizSettings;
export declare function cleanQuizSettings(input: Partial<Record<keyof QuizSettings, unknown>>): Partial<QuizSettings>;
export declare function readQuizDefaults(stored: unknown): QuizSettings;
export declare function loadQuizDefaults(m: EntityManager): Promise<QuizSettings>;
export declare function quizSettingsOf(q: Quiz): QuizSettings;
export declare function quizEntityFields(s: Partial<QuizSettings>): Partial<Quiz>;
export declare function newQuizFields(m: EntityManager): Promise<Partial<Quiz>>;
