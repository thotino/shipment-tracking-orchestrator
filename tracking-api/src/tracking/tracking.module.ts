import { Module } from "@nestjs/common";
import { TrackingService } from "./services/tracking.service";
import { TrackingController } from "./controllers/tracking.controller";
import { TrackingRepository } from "./repositories/tracking.repository";

@Module({
    controllers: [TrackingController],
    providers: [TrackingService, TrackingRepository],
})
export class TrackingModule {}
