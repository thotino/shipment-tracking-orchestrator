import {
    Controller,
    Get,
    Param,
    Query,
    NotFoundException,
    Res,
} from "@nestjs/common";
import { TrackingNotFoundError, TrackingService } from "../tracking.service";
import {
    SearchTrackingQueryDto,
    TrackingIdParamDto,
} from "../dto/get-tracking.dto";
import { SearchTrackingRequest } from "../repositories/tracking.repository";
import type { Response } from "express";
function buildContentRange(offset: number, itemsLength: number, total: number) {
    return itemsLength === 0
        ? `*/${total}`
        : `${offset}-${Math.max(offset + itemsLength - 1, 0)}/${total}`;
}
@Controller("tracking")
export class TrackingController {
    constructor(private readonly trackingService: TrackingService) {}

    @Get()
    async findAll(
        @Query() query: SearchTrackingQueryDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        const searchRequest: SearchTrackingRequest = query.toSearchRequest();
        const { total, items } =
            await this.trackingService.findAll(searchRequest);
        res.setHeader(
            "content-range",
            `items ${buildContentRange(query.offset, items.length, total)}`,
        );
        return items;
    }

    @Get(":id")
    async findOne(@Param() params: TrackingIdParamDto) {
        try {
            return await this.trackingService.findOne(params.id);
        } catch (error) {
            if (error instanceof TrackingNotFoundError) {
                throw new NotFoundException(error);
            }
            throw error;
        }
    }
}
