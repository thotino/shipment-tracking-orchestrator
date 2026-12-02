import type {
    LibrdKafkaError,
    TopicPartitionOffsetAndMetadata,
} from "@confluentinc/kafka-javascript";

declare module "@confluentinc/kafka-javascript/types/rdkafka.js" {
    interface KafkaConsumer {
        /**
         *
         * @param offsets - Array of `{topic, partition, offset}` or null
         * @param cb - A callback
         */
        commitCb(
            offsets: TopicPartitionOffsetAndMetadata[] | null,
            cb: (err: LibrdKafkaError | null) => void,
        ): this;
    }
}
