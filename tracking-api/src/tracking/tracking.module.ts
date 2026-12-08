import { Module } from "@nestjs/common";
import { TrackingService } from "./tracking.service";
import { TrackingController } from "./controllers/tracking.controller";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { TrackingRepository } from "./repositories/tracking.repository";
import TrackingStoreConnector from "./connectors/TrackingStoreConnector";

@Module({
    imports: [ConfigModule],
    controllers: [TrackingController],
    providers: [
        TrackingService,
        TrackingRepository,
        {
            provide: TrackingStoreConnector,
            inject: [ConfigService],
            useFactory: async (config: ConfigService) => {
                const trackingStoreConnector = new TrackingStoreConnector({
                    url: config.getOrThrow<string>("TRACKING_STORE_URL"),
                });
                await trackingStoreConnector.connect();
                return trackingStoreConnector;
            },
        },
    ],
})
export class TrackingModule {}
