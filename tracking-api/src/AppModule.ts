import { Module } from "@nestjs/common";
import { HealthController } from "./health/controllers/HealthController";
import { HealthService } from "./health/services/HealthService";

@Module({
    controllers: [HealthController],
    providers: [HealthService],
})
export class AppModule {}
