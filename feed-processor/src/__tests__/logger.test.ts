import { describe, expect, it } from "vitest";
import { logger } from "../logger.js";

describe("logger", () => {
    it("defines the supported log levels", () => {
        expect(logger.levels).toEqual({
            debug: 0,
            info: 1,
            warn: 2,
            error: 3,
        });
    });
});
