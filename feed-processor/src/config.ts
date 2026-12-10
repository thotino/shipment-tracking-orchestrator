import conf from "config";
import type { TrackingBrokerConnectorParams } from "./connectors/KafkaProducer";
type ConnectorsConfig = {
    TrackingBroker: TrackingBrokerConnectorParams;
};
const config = {
    connectors: conf.get("connectors") as ConnectorsConfig,
};
export default config;
