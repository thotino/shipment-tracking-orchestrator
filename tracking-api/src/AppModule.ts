import { Module } from "@nestjs/common";
import { HealthController } from "./controllers/HealthController.js";
import { HealthService } from "./services/HealthService.js";

@Module({
    controllers: [HealthController],
    providers: [HealthService],
})
export class AppModule {}
