import { Kafka, logLevel, Producer } from "kafkajs";

export type TrackingBrokerConnectorParams = {
    url: string;
    topic: string;
};

export default class KafkaProducer {
    #client: Kafka;
    #producer: Producer;
    constructor(params: TrackingBrokerConnectorParams) {
        this.#client = new Kafka({
            clientId: "shipment-tracking-producer",
            brokers: [params.url],
            logLevel: logLevel.DEBUG,
        });
        this.#producer = this.#client.producer();
    }
    get producer() {
        return this.#producer;
    }
    async connect() {
        await this.#producer.connect();
    }
    async close() {
        await this.#producer.disconnect();
    }
}
