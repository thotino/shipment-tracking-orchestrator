import * as connectors from "./connectors";
import { logger } from "./logger";
import IndexMessageService from "./services/IndexMessageService";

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
const controller = new AbortController();
async function main() {
    await startConnectors();
    await IndexMessageService.exec(controller.signal);
}
async function onTermination(error?: Error) {
    await stopConnectors();
    if (error != null) {
        logger.error(error);
        process.exit(1);
    }
    process.exit(0);
}
if (process.argv[1] === import.meta.filename) {
    main()
        .then(() => onTermination())
        .catch(onTermination);
    process.once("SIGINT", () => controller.abort());
    process.once("SIGTERM", () => controller.abort());
}
