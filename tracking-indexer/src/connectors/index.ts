import config from "../config";
import KafkaConsumerConnector from "./KafkaConsumerConnector";
import TrackingStoreConnector from "./TrackingStoreConnector";
const kafkaConsumerConnector = new KafkaConsumerConnector(config.connectors.TrackingBroker);
const trackingStoreConnector = new TrackingStoreConnector(config.connectors.TrackingStore);
export { kafkaConsumerConnector, trackingStoreConnector };
