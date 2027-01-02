import { EntityManager } from 'typeorm';
import { EnrolmentRollupService } from '../../enrolments/enrolment-rollup.service';
export declare function recalcCourseEnrolments(m: EntityManager, rollup: EnrolmentRollupService, courseId: string): Promise<void>;
