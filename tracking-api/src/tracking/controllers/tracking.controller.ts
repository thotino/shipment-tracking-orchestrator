import {
    Controller,
    Get,
    Param,
    Query,
    NotFoundException,
    Res,
} from "@nestjs/common";
import { TrackingNotFoundError, TrackingService } from "../tracking.service";
import { GetTrackingDto } from "../dto/get-tracking.dto";
import { SearchTrackingRequest } from "../repositories/tracking.repository";

@Controller("tracking")
export class TrackingController {
    constructor(private readonly trackingService: TrackingService) {}

    @Get()
    async findAll(
        @Query() query: GetTrackingDto,
        @Res({ passthrough: true }) res: Response,
    ) {
        const searchRequest: SearchTrackingRequest = {
            from: query.offset,
            size: query.limit,
            keywords: query.q,
        };
        const { total, items } =
            await this.trackingService.findAll(searchRequest);
        res.setHeader(
            "content-range",
            `items ${query.offset}-${Math.max(query.offset + items.length - 1, 0)}/${total}`,
        );
        return items;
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
