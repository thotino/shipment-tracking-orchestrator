import config from "../config";
import KafkaProducer from "./KafkaProducer";

const kafkaProducer = new KafkaProducer(config.connectors.TrackingBroker);
export { kafkaProducer };
