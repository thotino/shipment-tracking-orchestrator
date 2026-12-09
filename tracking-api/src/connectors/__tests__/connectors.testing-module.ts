import { Global, Module } from "@nestjs/common";
import { vi } from "vitest";
import TrackingStoreConnector from "../TrackingStoreConnector";

@Global()
@Module({
    providers: [
        {
            provide: TrackingStoreConnector,
            useValue: { client: {}, connect: vi.fn(), close: vi.fn() },
        },
    ],
    exports: [TrackingStoreConnector],
})
export class ConnectorsTestingModule {}
