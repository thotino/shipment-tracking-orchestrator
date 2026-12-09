import { Module } from "@nestjs/common";
import { HealthController } from "./health/controllers/HealthController";
import { HealthService } from "./health/services/HealthService";
import { ConfigModule } from "@nestjs/config";
import { TrackingModule } from "./tracking/tracking.module";
import { ConnectorsModule } from "./connectors/connectors.module";

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        TrackingModule,
        ConnectorsModule,
    ],
    controllers: [HealthController],
    providers: [HealthService],
})
export class AppModule {}
