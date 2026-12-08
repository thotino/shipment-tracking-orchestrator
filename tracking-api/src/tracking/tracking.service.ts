import { Injectable } from "@nestjs/common";
import {
    SearchTrackingRequest,
    TrackingRepository,
} from "./repositories/tracking.repository";
export class TrackingNotFoundError extends Error {
    code: string = "TRACKING_NOT_FOUND_ERROR";
    value: { id: string };
    constructor(id: string) {
        super("The tracking instance is not found");
        this.value = { id };
    }
}
@Injectable()
export class TrackingService {
    /**
     *
     */
    constructor(private readonly trackingRepository: TrackingRepository) {}
    async findAll(searchRequest: SearchTrackingRequest) {
        return await this.trackingRepository.findAll(searchRequest);
    }

    async findOne(id: string) {
        const track = await this.trackingRepository.findById(id);
        if (track == null) {
            throw new TrackingNotFoundError(id);
        }
        return track;
    }
}
