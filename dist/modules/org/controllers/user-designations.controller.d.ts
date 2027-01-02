import { AssignDesignationDto, ListAssignmentsDto, ListPlacesDto } from '../dto/user-designations.dto';
import { UserDesignationsService } from '../services/user-designations.service';
export declare class UserDesignationsController {
    private readonly svc;
    constructor(svc: UserDesignationsService);
    overview(query: ListAssignmentsDto): Promise<{
        items: Array<{
            user: import("../services/user-designations.service").Person;
            items: import("../services/user-designations.service").UserDesignationDto[];
        }>;
        page: number;
        pageSize: number;
        totalItems: number;
    }>;
    places(query: ListPlacesDto): Promise<{
        items: import("../services/user-designations.service").PlaceDto[];
        totalItems: number;
    }>;
    get(id: string): Promise<import("../services/user-designations.service").UserDesignationsDto>;
    assign(id: string, dto: AssignDesignationDto): Promise<import("../services/user-designations.service").UserDesignationsDto>;
    remove(id: string, placeId: number, designationId: number): Promise<import("../services/user-designations.service").UserDesignationsDto>;
}
