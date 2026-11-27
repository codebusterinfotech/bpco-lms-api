// src/modules/courses/quiz-settings.ts
//
// OP160 step 11: the ten quiz settings in one place. Used by a quiz's own configuration, the
// workspace "Quiz defaults" (copied into every new quiz) and "Apply these settings to all quizzes
// in this course", so the three always mean the same thing. Questions, title and instructions are
// not settings: they belong to each quiz.
import { EntityManager } from 'typeorm';
import { Quiz } from '../../entities/tenant/quiz.entity';

export interface QuizSettings {
  pass_mark_percent: number;
  /** null = no limit (0 on the screen). */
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

export const QUIZ_SETTING_KEYS = [
  'pass_mark_percent', 'max_attempts', 'cooldown_hours', 'time_limit_minutes', 'questions_per_screen',
  'show_correct_answers', 'show_explanations', 'randomise_question_order', 'randomise_option_order',
  'allow_retake_after_pass',
] as const satisfies ReadonlyArray<keyof QuizSettings>;

/** What a quiz gets when the workspace has set no defaults (the quizzes table defaults). */
export const BUILT_IN_QUIZ_DEFAULTS: QuizSettings = {
  pass_mark_percent: 70, max_attempts: null, cooldown_hours: null, time_limit_minutes: null,
  questions_per_screen: 'one', show_correct_answers: 'always', show_explanations: true,
  randomise_question_order: false, randomise_option_order: false, allow_retake_after_pass: false,
};

const SHOW_CORRECT = ['always', 'never', 'only_after_pass'];
const PER_SCREEN = ['one', 'all'];
const limit = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);

/**
 * Cleans a partial set of settings that already passed the DTO checks: 0 becomes null ("no limit"),
 * and anything not a known value is left out.
 */
export function cleanQuizSettings(input: Partial<Record<keyof QuizSettings, unknown>>): Partial<QuizSettings> {
  const out: Partial<QuizSettings> = {};
  const v = input;
  if (typeof v.pass_mark_percent === 'number' && Number.isInteger(v.pass_mark_percent))
    out.pass_mark_percent = Math.min(100, Math.max(1, v.pass_mark_percent));
  for (const k of ['max_attempts', 'cooldown_hours', 'time_limit_minutes'] as const)
    if (v[k] !== undefined) out[k] = limit(v[k]);
  if (typeof v.questions_per_screen === 'string' && PER_SCREEN.includes(v.questions_per_screen))
    out.questions_per_screen = v.questions_per_screen as QuizSettings['questions_per_screen'];
  if (typeof v.show_correct_answers === 'string' && SHOW_CORRECT.includes(v.show_correct_answers))
    out.show_correct_answers = v.show_correct_answers as QuizSettings['show_correct_answers'];
  for (const k of ['show_explanations', 'randomise_question_order', 'randomise_option_order', 'allow_retake_after_pass'] as const)
    if (typeof v[k] === 'boolean') out[k] = v[k] as boolean;
  return out;
}

/** The workspace defaults as saved (JSON), on top of the built-in ones; a bad saved value falls back. */
export function readQuizDefaults(stored: unknown): QuizSettings {
  const saved = stored && typeof stored === 'object' ? cleanQuizSettings(stored as Record<string, unknown>) : {};
  return { ...BUILT_IN_QUIZ_DEFAULTS, ...saved };
}

export async function loadQuizDefaults(m: EntityManager): Promise<QuizSettings> {
  const [row] = await m.query(`SELECT quiz_defaults FROM tenant_settings LIMIT 1`);
  return readQuizDefaults(row?.quiz_defaults);
}

/** A quiz's ten settings, as the API names them. */
export function quizSettingsOf(q: Quiz): QuizSettings {
  return {
    pass_mark_percent: q.passMarkPercent,
    max_attempts: q.maxAttempts,
    cooldown_hours: q.cooldownHours,
    time_limit_minutes: q.timeLimitMinutes,
    questions_per_screen: q.questionsPerScreen as QuizSettings['questions_per_screen'],
    show_correct_answers: q.showCorrectAnswers as QuizSettings['show_correct_answers'],
    show_explanations: q.showExplanations,
    randomise_question_order: q.randomiseQuestionOrder,
    randomise_option_order: q.randomiseOptionOrder,
    allow_retake_after_pass: q.allowRetakeAfterPass,
  };
}

/** The entity fields for a (partial) set of settings. */
export function quizEntityFields(s: Partial<QuizSettings>): Partial<Quiz> {
  const out: Partial<Quiz> = {};
  if (s.pass_mark_percent !== undefined) out.passMarkPercent = s.pass_mark_percent;
  if (s.max_attempts !== undefined) out.maxAttempts = s.max_attempts;
  if (s.cooldown_hours !== undefined) out.cooldownHours = s.cooldown_hours;
  if (s.time_limit_minutes !== undefined) out.timeLimitMinutes = s.time_limit_minutes;
  if (s.questions_per_screen !== undefined) out.questionsPerScreen = s.questions_per_screen;
  if (s.show_correct_answers !== undefined) out.showCorrectAnswers = s.show_correct_answers;
  if (s.show_explanations !== undefined) out.showExplanations = s.show_explanations;
  if (s.randomise_question_order !== undefined) out.randomiseQuestionOrder = s.randomise_question_order;
  if (s.randomise_option_order !== undefined) out.randomiseOptionOrder = s.randomise_option_order;
  if (s.allow_retake_after_pass !== undefined) out.allowRetakeAfterPass = s.allow_retake_after_pass;
  return out;
}

/** The fields a brand-new quiz starts with: the workspace Quiz defaults. */
export async function newQuizFields(m: EntityManager): Promise<Partial<Quiz>> {
  return quizEntityFields(await loadQuizDefaults(m));
}
