import { describe, expect, it } from "vitest";
import { HealthService } from "../HealthService.js";

describe("HealthService", () => {
    it("returns an ok status", () => {
        const service = new HealthService();

        expect(service.check()).toEqual({ status: "ok" });
    });
});
