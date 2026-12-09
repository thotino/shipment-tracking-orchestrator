import conf from "config";
import { TrackingBrokerConnectorParams } from "./connectors/KafkaConsumerConnector";
import { TrackingStoreConnectorParams } from "./connectors/TrackingStoreConnector";

type ConnectorsConfig = {
    TrackingBroker: TrackingBrokerConnectorParams;
    TrackingStore: TrackingStoreConnectorParams;
};

const config = {
    connectors: conf.get("connectors") as ConnectorsConfig,
};

export default config;
