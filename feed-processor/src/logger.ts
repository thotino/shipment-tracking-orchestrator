import { createLogger, transports } from "winston";

export const logger = createLogger({
    level: process.env.LOG_LEVEL ?? "info",
    levels: {
        debug: 0,
        info: 1,
        warn: 2,
        error: 3,
    },
    transports: [new transports.Console()],
});
