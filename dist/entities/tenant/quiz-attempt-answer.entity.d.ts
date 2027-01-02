export declare class QuizAttemptAnswer {
    id: string;
    attemptId: string;
    questionId: string;
    selectedOptionIds: string[];
    isCorrect: boolean | null;
    pointsEarned: string | null;
    answeredAt: Date;
}
