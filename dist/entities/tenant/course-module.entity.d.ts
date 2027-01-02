export declare class CourseModule {
    id: string;
    courseId: string;
    title: string;
    description: string | null;
    sortOrder: number;
    unlockOffsetDays: number | null;
    unlockDate: string | null;
    lessonCount: number;
    storageBytes: string;
    createdAt: Date;
    updatedAt: Date;
    deletedAt: Date | null;
}
