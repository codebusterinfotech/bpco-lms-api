"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BUILT_IN_QUIZ_DEFAULTS = exports.QUIZ_SETTING_KEYS = void 0;
exports.cleanQuizSettings = cleanQuizSettings;
exports.readQuizDefaults = readQuizDefaults;
exports.loadQuizDefaults = loadQuizDefaults;
exports.quizSettingsOf = quizSettingsOf;
exports.quizEntityFields = quizEntityFields;
exports.newQuizFields = newQuizFields;
exports.QUIZ_SETTING_KEYS = [
    'pass_mark_percent', 'max_attempts', 'cooldown_hours', 'time_limit_minutes', 'questions_per_screen',
    'show_correct_answers', 'show_explanations', 'randomise_question_order', 'randomise_option_order',
    'allow_retake_after_pass',
];
exports.BUILT_IN_QUIZ_DEFAULTS = {
    pass_mark_percent: 70, max_attempts: null, cooldown_hours: null, time_limit_minutes: null,
    questions_per_screen: 'one', show_correct_answers: 'always', show_explanations: true,
    randomise_question_order: false, randomise_option_order: false, allow_retake_after_pass: false,
};
const SHOW_CORRECT = ['always', 'never', 'only_after_pass'];
const PER_SCREEN = ['one', 'all'];
const limit = (v) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);
function cleanQuizSettings(input) {
    const out = {};
    const v = input;
    if (typeof v.pass_mark_percent === 'number' && Number.isInteger(v.pass_mark_percent))
        out.pass_mark_percent = Math.min(100, Math.max(1, v.pass_mark_percent));
    for (const k of ['max_attempts', 'cooldown_hours', 'time_limit_minutes'])
        if (v[k] !== undefined)
            out[k] = limit(v[k]);
    if (typeof v.questions_per_screen === 'string' && PER_SCREEN.includes(v.questions_per_screen))
        out.questions_per_screen = v.questions_per_screen;
    if (typeof v.show_correct_answers === 'string' && SHOW_CORRECT.includes(v.show_correct_answers))
        out.show_correct_answers = v.show_correct_answers;
    for (const k of ['show_explanations', 'randomise_question_order', 'randomise_option_order', 'allow_retake_after_pass'])
        if (typeof v[k] === 'boolean')
            out[k] = v[k];
    return out;
}
function readQuizDefaults(stored) {
    const saved = stored && typeof stored === 'object' ? cleanQuizSettings(stored) : {};
    return { ...exports.BUILT_IN_QUIZ_DEFAULTS, ...saved };
}
async function loadQuizDefaults(m) {
    const [row] = await m.query(`SELECT quiz_defaults FROM tenant_settings LIMIT 1`);
    return readQuizDefaults(row?.quiz_defaults);
}
function quizSettingsOf(q) {
    return {
        pass_mark_percent: q.passMarkPercent,
        max_attempts: q.maxAttempts,
        cooldown_hours: q.cooldownHours,
        time_limit_minutes: q.timeLimitMinutes,
        questions_per_screen: q.questionsPerScreen,
        show_correct_answers: q.showCorrectAnswers,
        show_explanations: q.showExplanations,
        randomise_question_order: q.randomiseQuestionOrder,
        randomise_option_order: q.randomiseOptionOrder,
        allow_retake_after_pass: q.allowRetakeAfterPass,
    };
}
function quizEntityFields(s) {
    const out = {};
    if (s.pass_mark_percent !== undefined)
        out.passMarkPercent = s.pass_mark_percent;
    if (s.max_attempts !== undefined)
        out.maxAttempts = s.max_attempts;
    if (s.cooldown_hours !== undefined)
        out.cooldownHours = s.cooldown_hours;
    if (s.time_limit_minutes !== undefined)
        out.timeLimitMinutes = s.time_limit_minutes;
    if (s.questions_per_screen !== undefined)
        out.questionsPerScreen = s.questions_per_screen;
    if (s.show_correct_answers !== undefined)
        out.showCorrectAnswers = s.show_correct_answers;
    if (s.show_explanations !== undefined)
        out.showExplanations = s.show_explanations;
    if (s.randomise_question_order !== undefined)
        out.randomiseQuestionOrder = s.randomise_question_order;
    if (s.randomise_option_order !== undefined)
        out.randomiseOptionOrder = s.randomise_option_order;
    if (s.allow_retake_after_pass !== undefined)
        out.allowRetakeAfterPass = s.allow_retake_after_pass;
    return out;
}
async function newQuizFields(m) {
    return quizEntityFields(await loadQuizDefaults(m));
}
//# sourceMappingURL=quiz-settings.js.map