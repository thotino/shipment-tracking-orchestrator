import "reflect-metadata";
import { Test } from "@nestjs/testing";
import { describe, expect, it, vi } from "vitest";
import { HealthService } from "../../services/HealthService.js";
import { HealthController } from "../HealthController.js";

describe("HealthController", () => {
    it("delegates to HealthService and returns its status", async () => {
        const check = vi.fn().mockReturnValue({ status: "ok" });
        const moduleRef = await Test.createTestingModule({
            controllers: [HealthController],
            providers: [{ provide: HealthService, useValue: { check } }],
        }).compile();

        const controller = moduleRef.get(HealthController);

        expect(controller.getHealth()).toEqual({ status: "ok" });
        expect(check).toHaveBeenCalledOnce();
    });
});
