import {
    Controller,
    Get,
    Post,
    Body,
    Patch,
    Param,
    Delete,
    Query,
    NotFoundException,
} from "@nestjs/common";
import { TrackingNotFoundError, TrackingService } from "./tracking.service";
import { CreateTrackingDto } from "./dto/create-tracking.dto";
import { UpdateTrackingDto } from "./dto/update-tracking.dto";

@Controller("tracking")
export class TrackingController {
    constructor(private readonly trackingService: TrackingService) {}

    @Get()
    findAll(@Query("from") from: string) {
        return this.trackingService.findAll();
    }

    @Get(":id")
    async findOne(@Param("id") id: string) {
        try {
            return await this.trackingService.findOne(id);
        } catch (error) {
            if (error instanceof TrackingNotFoundError) {
                throw new NotFoundException(error);
            }
            throw error;
        }
    }
}
