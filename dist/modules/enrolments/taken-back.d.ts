export declare const TAKEN_BACK_SQL = "(e.status = 'cancelled' AND e.source_type = 'audience' AND e.cancelled_by IS NULL)";
export declare const isTakenBack: (e: {
    status: string;
    sourceType: string;
    cancelledBy: string | null;
}) => boolean;
