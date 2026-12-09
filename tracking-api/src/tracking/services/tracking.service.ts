import { Injectable } from "@nestjs/common";
import { TrackingRepository } from "../repositories/tracking.repository";
import { TrackingNotFoundError } from "../errors/TrackingNotFoundError";
import type { SearchTrackingRequest } from "../../types/search-tracking";
// type TrackingPage = {total: number, items: Tracking[]}
@Injectable()
export class TrackingService {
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
