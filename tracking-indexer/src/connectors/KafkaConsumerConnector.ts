import { BaseConnectorInterface } from "../types/connector";
import { RdKafka, SubscribeTopicList } from "@confluentinc/kafka-javascript";
export default class KafkaConsumerConnector implements BaseConnectorInterface {
    readonly consumer: RdKafka.KafkaConsumer;
    #topics: SubscribeTopicList = ["shipment-tracking"];

    constructor() {
        this.consumer = new RdKafka.KafkaConsumer({
            "bootstrap.servers": "localhost:9092",
            "enable.auto.commit": false,
            "auto.offset.reset": "earliest",
            "group.id": "shipment-tracking-consumer-group",
        });
    }

    async connect() {
        await new Promise<void>((resolve, reject) => {
            this.consumer.connect({}, err =>
                err != null ? reject(err) : resolve(),
            );
        });
        this.consumer.subscribe(this.#topics);
    }

    async close() {
        await new Promise<void>((resolve, reject) => {
            this.consumer.disconnect(err =>
                err != null ? reject(err) : resolve(),
            );
        });
    }

    #consumeBatch(size: number): Promise<RdKafka.Message[]> {
        return new Promise((resolve, reject) => {
            this.consumer.consume(size, (err, messages) =>
                err != null ? reject(err) : resolve(messages),
            );
        });
    }
    commit(offsets: RdKafka.TopicPartitionOffset[]): Promise<void> {
        return new Promise((resolve, reject) => {
            this.consumer.commitCb(offsets, err =>
                err != null ? reject(err) : resolve(),
            );
        });
    }
    async *batches(size: number, signal?: AbortSignal) {
        while (!signal?.aborted) {
            const messages = await this.#consumeBatch(size);
            if (messages.length > 0) yield messages;
        }
    }
}
