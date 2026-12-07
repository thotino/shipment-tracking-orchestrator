import { Module } from "@nestjs/common";
import { HealthController } from "./health/controllers/HealthController";
import { HealthService } from "./health/services/HealthService";
import { ConfigModule } from "@nestjs/config";
import { TrackingModule } from "./tracking/tracking.module";

@Module({
    imports: [ConfigModule.forRoot({ isGlobal: true }), TrackingModule],
    controllers: [HealthController],
    providers: [HealthService],
})
export class AppModule {}
