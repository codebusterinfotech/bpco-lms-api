export declare class Quiz {
    id: string;
    courseId: string;
    lessonId: string | null;
    title: string;
    description: string | null;
    instructions: string | null;
    passMarkPercent: number;
    randomiseQuestionOrder: boolean;
    randomiseOptionOrder: boolean;
    maxAttempts: number | null;
    cooldownHours: number | null;
    timeLimitMinutes: number | null;
    showCorrectAnswers: string;
    showExplanations: boolean;
    questionsPerScreen: string;
    allowRetakeAfterPass: boolean;
    questionCount: number;
    totalPoints: number;
    attemptCount: number;
    avgScorePercent: string | null;
    passRatePercent: string | null;
    cachedMostMissedQuestionId: string | null;
    cachedStatsLastRecomputedAt: Date | null;
    createdBy: string;
    createdAt: Date;
    updatedAt: Date;
}
