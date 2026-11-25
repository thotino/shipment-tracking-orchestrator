import { TopicMessages, ProducerBatch } from "kafkajs";
import { kafkaProducer } from "../connectors";
import { TrackingMessage } from "../types";
import { batchify } from "../utils";

export default class MessageRepository {
    static async produce(messages: AsyncIterable<TrackingMessage>) {
        for await (const messagesBatch of batchify(messages)) {
            const formattedMessages = messagesBatch.map(message => {
                return { key: message.id, value: JSON.stringify(message) };
            });
            const topicMessages: TopicMessages = {
                topic: "shipment-tracking",
                messages: formattedMessages,
            };
            const batch: ProducerBatch = {
                topicMessages: [topicMessages],
            };
            return await kafkaProducer.producer.sendBatch(batch);
        }
    }
}
