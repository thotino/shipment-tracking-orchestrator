import { RdKafka } from "@confluentinc/kafka-javascript";
import { kafkaConsumerConnector } from "../connectors";
import { logger } from "../logger";

export default class TrackingMessageRepository {
    static #treatBatch(messages: RdKafka.Message[]) {
        const formattedMessages = [];
        const positions: Map<string, number[]> = new Map();
        for (const msg of messages) {
            const key = `${msg.topic}/${msg.partition}`;
            const offsets = positions.get(key) ?? [];
            offsets.push(msg.offset);
            positions.set(key, offsets);
            if (msg.value != null) {
                try {
                    formattedMessages.push(JSON.parse(msg.value.toString()));
                } catch (error) {
                    logger.error(error);
                    continue;
                }
            }
        }
        return { documents: formattedMessages, positions };
    }
    static ackBatch(positions: Map<string, number[]>) {
        const offsets: RdKafka.TopicPartitionOffset[] = [];
        for (const [key, values] of positions.entries()) {
            const maxOffset = Math.max(...values);
            offsets.push({
                topic: key.split("/")[0],
                partition: parseInt(key.split("/")[1]),
                offset: maxOffset + 1,
            });
        }
        kafkaConsumerConnector.ack(offsets);
    }
    static async prepareSnapshot() {
        return await kafkaConsumerConnector.prepareSnapshot();
    }
    static isComplete() {
        return kafkaConsumerConnector.isDrained();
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
