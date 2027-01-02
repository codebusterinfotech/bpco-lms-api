import { PlaceType } from '../../../entities/tenant/place.entity';
export declare class AssignDesignationDto {
    designationId: number;
    placeIds: number[];
}
export declare class ListPlacesDto {
    q?: string;
    type?: PlaceType;
    wing?: 'male' | 'female';
}
export declare const ASSIGNMENT_SHOW: readonly ["any", "with", "several", "none"];
export declare class ListAssignmentsDto {
    q?: string;
    designationId?: number;
    show?: (typeof ASSIGNMENT_SHOW)[number];
    page?: number;
    pageSize?: number;
}
