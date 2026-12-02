import { RdKafka, TopicPartitionOffset } from "@confluentinc/kafka-javascript";
import { kafkaConsumerConnector } from "../connectors";

export default class TrackingMessageRepository {
    static #treatBatch(messages: RdKafka.Message[]) {
        const formattedMessages = messages
            .filter(msg => msg.value != null)
            .map(msg => {
                return JSON.parse(msg.value.toString());
            });
        const positions: Map<string, number[]> = new Map();
        for (const msg of messages) {
            const key = `${msg.topic}/${msg.partition}`;
            const offsets = positions.get(key) ?? [];
            offsets.push(msg.offset);
            positions.set(key, offsets);
        }
        return { documents: formattedMessages, positions };
    }
    static async ackBatch(positions: Map<string, number[]>) {
        for (const [key, values] of positions.entries()) {
            const offsets: RdKafka.TopicPartitionOffset[] = values.map(val => ({
                topic: key.split("/")[0],
                partition: parseInt(key.split("/")[1]),
                offset: val
            }));
            await kafkaConsumerConnector.commit(offsets);
        }
    }
    static async *start(signal?: AbortSignal) {
        for await (const messagesBatch of kafkaConsumerConnector.batches(
            10,
            signal,
        )) {
            yield TrackingMessageRepository.#treatBatch(messagesBatch);
        }
    }
}
