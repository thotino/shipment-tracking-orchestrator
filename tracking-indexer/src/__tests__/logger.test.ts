import { describe, expect, it } from "vitest";
import { levels, logger } from "../logger.js";

describe("logger", () => {
    it("exposes only debug, info, warn and error levels", () => {
        expect(Object.keys(levels).sort()).toEqual(
            ["debug", "error", "info", "warn"].sort(),
        );
    });

    it("provides a log method for each level", () => {
        expect(typeof logger.debug).toBe("function");
        expect(typeof logger.info).toBe("function");
        expect(typeof logger.warn).toBe("function");
        expect(typeof logger.error).toBe("function");
    });

    it("uses a console transport", () => {
        expect(logger.transports).toHaveLength(1);
        expect(logger.transports[0]?.constructor.name).toBe("Console");
    });
});
