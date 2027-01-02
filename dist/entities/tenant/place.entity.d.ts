export declare const PLACE_TYPES: readonly ["department", "region", "zone", "xetra", "mandal"];
export type PlaceType = (typeof PLACE_TYPES)[number];
export declare class Place {
    id: number;
    type: PlaceType;
    kind: string;
    name: string;
    nameG: string | null;
    wing: 'male' | 'female';
    parentId: number | null;
    lft: number;
    rgt: number;
    isPrMandal: boolean;
    regNo: string | null;
    printOrder: string | null;
    createdAt: Date;
    updatedAt: Date;
}
