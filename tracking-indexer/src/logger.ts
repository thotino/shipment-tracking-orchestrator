import { createLogger, format, transports } from "winston";

export const levels = {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3,
} as const;

export type LogLevel = keyof typeof levels;

const isLogLevel = (value: string | undefined): value is LogLevel =>
    value !== undefined && Object.hasOwn(levels, value);

const envLevel = process.env.LOG_LEVEL;

export const logger = createLogger({
    levels,
    level: isLogLevel(envLevel) ? envLevel : "info",
    format: format.combine(
        format.timestamp(),
        format.errors({ stack: true }),
        format.json(),
    ),
    transports: [new transports.Console()],
});
