import { Controller, Get, HttpCode, HttpStatus, Inject } from "@nestjs/common";
import { HealthService, type HealthStatus } from "../services/HealthService.js";

@Controller("health")
export class HealthController {
    // Explicit @Inject: tsx/vitest transpilers do not emit decorator metadata.
    constructor(
        @Inject(HealthService) private readonly healthService: HealthService,
    ) {}

    @Get()
    @HttpCode(HttpStatus.OK)
    getHealth(): HealthStatus {
        return this.healthService.check();
    }
}
