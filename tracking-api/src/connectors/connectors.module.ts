import {
    Global,
    Inject,
    Injectable,
    Module,
    OnApplicationBootstrap,
    OnApplicationShutdown,
} from "@nestjs/common";
import TrackingStoreConnector from "./TrackingStoreConnector";
import { ConfigService } from "@nestjs/config";
import { BaseConnectorInterface } from "../types/connector";

const CONNECTORS = "CONNECTORS";

@Injectable()
class ConnectorsLifecycle
    implements OnApplicationBootstrap, OnApplicationShutdown
{
    constructor(
        @Inject(CONNECTORS)
        private readonly connectors: BaseConnectorInterface[],
    ) {}
    async onApplicationBootstrap() {
        await Promise.all(
            this.connectors.map(connector => connector.connect()),
        );
    }
    async onApplicationShutdown() {
        await Promise.all(this.connectors.map(connector => connector.close()));
    }
}

@Global()
@Module({
    providers: [
        {
            provide: TrackingStoreConnector,
            inject: [ConfigService],
            useFactory: (config: ConfigService) =>
                new TrackingStoreConnector({
                    url: config.getOrThrow<string>("TRACKING_STORE_URL"),
                }),
        },
        {
            provide: CONNECTORS,
            inject: [TrackingStoreConnector],
            useFactory: (...connectors: BaseConnectorInterface[]) => connectors,
        },
        ConnectorsLifecycle,
    ],
    exports: [TrackingStoreConnector],
})
export class ConnectorsModule {}
