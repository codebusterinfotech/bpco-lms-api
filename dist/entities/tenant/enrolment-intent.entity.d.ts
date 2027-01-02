export declare class EnrolmentIntent {
    id: string;
    courseId: string;
    userId: string;
    sourceType: string;
    sourceDepartmentId: string | null;
    sourceCohortId: string | null;
    requestedBy: string | null;
    requestedDueDate: Date | null;
    resolution: string;
    resultingEnrolmentId: string | null;
    createdAt: Date;
}
