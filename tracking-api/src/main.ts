import "reflect-metadata";
import { Logger, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./AppModule.js";

const DEFAULT_PORT = 3000;

const resolvePort = (value: string | undefined): number => {
    const port = Number(value);
    return Number.isInteger(port) && port > 0 && port < 65536
        ? port
        : DEFAULT_PORT;
};

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create(AppModule);
    app.enableShutdownHooks();
    app.useGlobalPipes(
        new ValidationPipe({
            transform: true,
            whitelist: true,
            forbidNonWhitelisted: true,
        }),
    );

    const port = resolvePort(process.env.PORT);
    await app.listen(port);
    Logger.log(`tracking-api listening on port ${port}`, "Bootstrap");
}

bootstrap().catch((error: unknown) => {
    Logger.error(error, "Bootstrap");
    process.exit(1);
});
