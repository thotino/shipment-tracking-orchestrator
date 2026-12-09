import { Injectable } from "@nestjs/common";
import TrackingStoreConnector from "../../connectors/TrackingStoreConnector";
import { errors } from "@elastic/elasticsearch";
import { type ITracking, Tracking } from "../entities/tracking.entity";
import { SearchTotalHits } from "@elastic/elasticsearch/lib/api/types";
import type { SearchTrackingRequest } from "../../types/search-tracking";
const INDEX_ALIAS = "latest-shipment-tracking";

@Injectable()
export class TrackingRepository {
    constructor(private readonly trackingStore: TrackingStoreConnector) {}
    async findById(id: string) {
        try {
            const res = await this.trackingStore.client.get<ITracking>({
                index: INDEX_ALIAS,
                id,
            });
            return Tracking.from(res);
        } catch (error) {
            if (
                error instanceof errors.ResponseError &&
                error.meta.statusCode === 404
            ) {
                return null;
            }
            throw error;
        }
    }
    async findAll(req: SearchTrackingRequest) {
        const res = await this.trackingStore.client.search<ITracking>({
            index: INDEX_ALIAS,
            from: req.from,
            size: req.size,
            track_total_hits: true,
            query:
                req.keywords != null
                    ? {
                          multi_match: {
                              query: req.keywords,
                              fields: ["*"],
                              operator: "AND",
                              lenient: true,
                              fuzziness: "AUTO",
                          },
                      }
                    : { match_all: {} },
            sort: [{ _score: { order: "desc" } }, { _id: "asc" }],
        });
        return {
            total: (res.hits.total as SearchTotalHits)?.value ?? 0,
            items: res.hits.hits.map(hit => Tracking.from(hit)),
        };
    }
}
