import type { SearchHit } from "@elastic/elasticsearch/lib/api/types";

export interface ITracking {
    id: string;
    [k: string]: unknown;
}

export type TrackingHit = Pick<SearchHit<ITracking>, "_id" | "_source">;

export class Tracking implements ITracking {
    readonly id: string;
    readonly [k: string]: unknown;

    constructor(id: string, attributes: Omit<ITracking, "id">) {
        Object.assign(this, attributes);
        this.id = id;
    }
    static from(hit: TrackingHit) {
        if (hit._id == null || hit._source == null) {
            throw new Error("INVALID_TRACKING_HIT_ERR");
        }
        return new Tracking(hit._id, hit._source);
    }
}
