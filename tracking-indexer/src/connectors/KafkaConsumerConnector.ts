import { BaseConnectorInterface } from "../types/connector";
import { RdKafka } from "@confluentinc/kafka-javascript";
class ConsumptionNotPrepared extends Error {
    /**
     *
     */
    constructor() {
        super("ERR_CONSUMPTION_NOT_PREPARED");
    }
}

export type TrackingBrokerConnectorParams = {
    url: string;
    topic: string;
};

export default class KafkaConsumerConnector implements BaseConnectorInterface {
    readonly consumer: RdKafka.KafkaConsumer;
    #topic: string = "shipment-tracking";
    #isPrepared: boolean = false;
    #targets: Map<number, number> = new Map();
    #progress: Map<number, number> = new Map();

    constructor(params: TrackingBrokerConnectorParams) {
        this.#topic = params.topic;
        this.consumer = new RdKafka.KafkaConsumer({
            "bootstrap.servers": params.url,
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
    }

    async close() {
        await new Promise<void>((resolve, reject) => {
            this.consumer.disconnect(err =>
                err != null ? reject(err) : resolve(),
            );
        });
    }

    #clearPartitionOffsetMaps() {
        this.#targets.clear();
        this.#progress.clear();
        this.#isPrepared = false;
    }

    #consumeBatch(size: number): Promise<RdKafka.Message[]> {
        return new Promise((resolve, reject) => {
            this.consumer.consume(size, (err, messages) =>
                err != null ? reject(err) : resolve(messages),
            );
        });
    }

    ack(offsets: RdKafka.TopicPartitionOffset[]) {
        for (const offset of offsets) {
            const curPartition = offset.partition;
            this.#progress.set(
                curPartition,
                Math.max(offset.offset, this.#progress.get(curPartition) ?? 0),
            );
        }
    }
    async *batches(size: number, signal?: AbortSignal) {
        if (!this.#isPrepared) {
            throw new ConsumptionNotPrepared();
        }
        while (!signal?.aborted && !this.isDrained()) {
            const messages = await this.#consumeBatch(size);
            if (messages.length > 0) yield messages;
        }
    }

    async prepareSnapshot() {
        this.#clearPartitionOffsetMaps();
        const topicMetadata: RdKafka.TopicMetadata | null = await new Promise(
            (resolve, reject) => {
                this.consumer.getMetadata(
                    { topic: this.#topic },
                    (err, data) =>
                        err != null
                            ? reject(err)
                            : resolve(
                                  data.topics.find(
                                      topic => topic.name === this.#topic,
                                  ) ?? null,
                              ),
                );
            },
        );
        if (
            topicMetadata == null ||
            topicMetadata.name !== this.#topic ||
            topicMetadata.partitions.length === 0
        ) {
            throw new Error("FAILED_TO_GET_TOPIC");
        }
        const assignments: RdKafka.Assignment[] = await Promise.all(
            topicMetadata.partitions.map(async partitionMetadata => {
                const { lowOffset, highOffset }: RdKafka.WatermarkOffsets =
                    await new Promise((resolve, reject) =>
                        this.consumer.queryWatermarkOffsets(
                            topicMetadata.name,
                            partitionMetadata.id,
                            (err, offsets) =>
                                err != null ? reject(err) : resolve(offsets),
                        ),
                    );
                this.#targets.set(partitionMetadata.id, highOffset);
                this.#progress.set(partitionMetadata.id, lowOffset);
                return {
                    topic: topicMetadata.name,
                    partition: partitionMetadata.id,
                    offset: lowOffset,
                };
            }),
        );
        this.consumer.assign(assignments);
        this.#isPrepared = true;
    }
    isDrained() {
        return Array.from(this.#targets.entries()).every(
            ([partitionId, targetOffset]) => {
                if (!this.#progress.has(partitionId)) {
                    return false;
                }
                const offset = this.#progress.get(partitionId)!;
                return offset >= targetOffset;
            },
        );
    }
}
