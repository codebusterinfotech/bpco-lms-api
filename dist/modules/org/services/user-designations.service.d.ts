import { EntityManager } from 'typeorm';
import { AuditService } from '../../../common/services/audit.service';
import { TenantDataSourceService } from '../../../database/tenant-data-source.factory';
import { PlaceType } from '../../../entities/tenant/place.entity';
import { AssignDesignationDto, ListAssignmentsDto, ListPlacesDto } from '../dto/user-designations.dto';
import { AudienceSyncService } from '../../enrolments/audience-sync.service';
export interface PlaceDto {
    id: number;
    type: PlaceType;
    kind: string;
    name: string;
    nameG: string | null;
    wing: 'male' | 'female';
    path: string[];
}
export interface UserDesignationDto {
    place: PlaceDto;
    designation: {
        id: number;
        name: string;
        dgName: string;
    };
}
export interface Person {
    id: string;
    name: string;
    employeeId: string | null;
    gender: 'male' | 'female' | null;
}
export interface UserDesignationsDto {
    user: Person;
    designation: string | null;
    items: UserDesignationDto[];
}
export declare const PLACE_JSON = "json_build_object('id', p.id, 'type', p.type, 'kind', p.kind, 'name', p.name, 'nameG', p.name_g, 'wing', p.wing,\n  'path', to_json(array_remove(ARRAY[\n    CASE WHEN a1.type <> 'department' THEN a1.name END,\n    CASE WHEN a2.type <> 'department' THEN a2.name END,\n    CASE WHEN a3.type <> 'department' THEN a3.name END], NULL)))";
export declare const PLACES_ABOVE = "LEFT JOIN place_master a1 ON a1.id = p.parent_id\n  LEFT JOIN place_master a2 ON a2.id = a1.parent_id\n  LEFT JOIN place_master a3 ON a3.id = a2.parent_id";
export declare const containsText: (q: string) => string;
export declare class UserDesignationsService {
    private readonly tenantDb;
    private readonly audit;
    private readonly audience;
    constructor(tenantDb: TenantDataSourceService, audit: AuditService, audience: AudienceSyncService);
    get(userId: string): Promise<UserDesignationsDto>;
    assign(userId: string, dto: AssignDesignationDto): Promise<UserDesignationsDto>;
    remove(userId: string, placeId: number, designationId: number): Promise<UserDesignationsDto>;
    changeOnlyOne(m: EntityManager, userId: string, name: string | null): Promise<void>;
    places(query: ListPlacesDto): Promise<{
        items: PlaceDto[];
        totalItems: number;
    }>;
    overview(query: ListAssignmentsDto): Promise<{
        items: Array<{
            user: Person;
            items: UserDesignationDto[];
        }>;
        page: number;
        pageSize: number;
        totalItems: number;
    }>;
    private read;
    private itemsOf;
    private lockPerson;
    private showHighest;
    private log;
    private personNotFound;
}
