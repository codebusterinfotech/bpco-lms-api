export declare class QuizQuestion {
    id: string;
    quizId: string;
    questionType: string;
    questionText: string;
    explanation: string | null;
    points: number;
    partialCreditEnabled: boolean;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
}
