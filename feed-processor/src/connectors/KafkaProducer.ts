import { Kafka, logLevel, Producer } from "kafkajs";
export default class KafkaProducer {
    #client: Kafka;
    #producer: Producer;
    constructor() {
        this.#client = new Kafka({
            clientId: "shipment-tracking-producer",
            brokers: ["localhost:9092"],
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
