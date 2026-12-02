import KafkaConsumerConnector from "./KafkaConsumerConnector";
import TrackingStoreConnector from "./TrackingStoreConnector";
const kafkaConsumerConnector = new KafkaConsumerConnector();
const trackingStoreConnector = new TrackingStoreConnector({
    url: "http://localhost:9200",
});
export { kafkaConsumerConnector, trackingStoreConnector };
