export declare class QuizAttempt {
    id: string;
    quizId: string;
    userId: string;
    enrolmentId: string;
    attemptNumber: number;
    totalQuestions: number;
    totalPoints: number;
    passMarkPercent: number;
    earnedPoints: string;
    correctCount: number;
    scorePercent: string | null;
    passed: boolean | null;
    status: string;
    startedAt: Date;
    submittedAt: Date | null;
    timeSpentSeconds: number | null;
    createdAt: Date;
}
