import { DesignationsService } from '../services/designations.service';
export declare class DesignationsController {
    private readonly svc;
    constructor(svc: DesignationsService);
    list(): Promise<{
        items: import("../services/designations.service").DesignationDto[];
    }>;
}
