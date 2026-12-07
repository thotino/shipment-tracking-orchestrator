import { Injectable } from "@nestjs/common";
import TrackingStoreConnector from "../connectors/TrackingStoreConnector";
import { errors } from "@elastic/elasticsearch";
const INDEX_ALIAS = "latest-shipment-tracking";

@Injectable()
export class TrackingRepository {
    constructor(private readonly trackingStore: TrackingStoreConnector) {}
    async findById(id: string) {
        try {
            const res = await this.trackingStore.client.get({
                index: INDEX_ALIAS,
                id,
            });
            return res._source ?? null;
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
}
