import path from "node:path";
import * as connectors from "./connectors";
import MessageProductionService from "./services/MessageProductionService";
import { logger } from "./logger";
async function startConnectors() {
    await Promise.all(
        Object.values(connectors).map(connector => connector.connect()),
    );
}
async function stopConnectors() {
    await Promise.all(
        Object.values(connectors).map(connector => connector.close()),
    );
}
async function onTermination(error?: Error) {
    await stopConnectors();
    if (error != null) {
        logger.error(error);
    }
}
async function main() {
    await startConnectors();
    await MessageProductionService.exec(
        path.resolve(import.meta.dirname, "../data/expeditions.csv"),
    );
}
if (process.argv[1] === import.meta.filename) {
    main()
        .then(() => onTermination())
        .catch(onTermination);
    process.on("SIGINT", onTermination);
    process.on("SIGTERM", onTermination);
}
