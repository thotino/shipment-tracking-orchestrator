import { TopicMessages, ProducerBatch } from "kafkajs";
import { kafkaProducer } from "../connectors";
import { ShipmentTrackingMessage } from "../types/tracking-messages";
import { batchify } from "../utils";
import config from "../config";

export default class MessageRepository {
    static async produce(messages: AsyncIterable<ShipmentTrackingMessage>) {
        for await (const messagesBatch of batchify(messages)) {
            const formattedMessages = messagesBatch.map(message => {
                return { key: message.id, value: JSON.stringify(message) };
            });
            const topicMessages: TopicMessages = {
                topic: config.connectors.TrackingBroker.topic,
                messages: formattedMessages,
            };
            const batch: ProducerBatch = {
                topicMessages: [topicMessages],
            };
            await kafkaProducer.producer.sendBatch(batch);
        }
    }
}
