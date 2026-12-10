import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";

vi.mock("../../connectors", () => ({
    kafkaProducer: {
        producer: {
            sendBatch: vi.fn(),
        },
    },
}));

import config from "../../config";
import { kafkaProducer } from "../../connectors";
import MessageRepository from "../MessageRepository";

const topic = config.connectors.TrackingBroker.topic;

describe("MessageRepository", () => {
    describe("produce", () => {
        it("sends a single batch to the configured topic with id as key and the full JSON as value", async () => {
            vi.mocked(kafkaProducer.producer.sendBatch).mockResolvedValue([]);
            const messageA = {
                id: "A",
                status: "DELIVERED",
                carrier: "UPS",
                updatedAt: "2026-01-01T10:00:00.000Z",
            };
            const messageB = { id: "B", status: "IN_TRANSIT", carrier: "DHL" };

            await MessageRepository.produce(
                Readable.from([messageA, messageB]),
            );

            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledTimes(1);
            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledWith({
                topicMessages: [
                    {
                        topic,
                        messages: [
                            { key: "A", value: JSON.stringify(messageA) },
                            { key: "B", value: JSON.stringify(messageB) },
                        ],
                    },
                ],
            });
        });

        it("serializes messages containing special characters and nested objects", async () => {
            vi.mocked(kafkaProducer.producer.sendBatch).mockResolvedValue([]);
            const message = {
                id: 'é/"quoted"\n#1',
                address: { city: "Saint-Étienne", lines: ['1 rue "A"', "€"] },
                events: [{ code: 1, label: "picked\tup" }],
            };

            await MessageRepository.produce(Readable.from([message]));

            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledWith({
                topicMessages: [
                    {
                        topic,
                        messages: [
                            {
                                key: 'é/"quoted"\n#1',
                                value: JSON.stringify(message),
                            },
                        ],
                    },
                ],
            });
            const [[sentBatch]] = vi.mocked(kafkaProducer.producer.sendBatch)
                .mock.calls;
            expect(
                JSON.parse(
                    sentBatch.topicMessages![0].messages[0].value as string,
                ),
            ).toEqual(message);
        });

        it("splits 250 messages into batches of 100, 100 and 50, preserving order", async () => {
            vi.mocked(kafkaProducer.producer.sendBatch).mockResolvedValue([]);
            const messages = Array.from({ length: 250 }, (_, index) => ({
                id: `ID-${index}`,
                status: "IN_TRANSIT",
            }));

            await MessageRepository.produce(Readable.from(messages));

            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledTimes(3);
            const calls = vi.mocked(kafkaProducer.producer.sendBatch).mock
                .calls;
            expect(
                calls.map(([batch]) => batch.topicMessages![0].messages.length),
            ).toEqual([100, 100, 50]);
            const sentKeys = calls.flatMap(([batch]) =>
                batch.topicMessages![0].messages.map(message => message.key),
            );
            expect(sentKeys).toEqual(messages.map(message => message.id));
            expect(new Set(sentKeys).size).toBe(250);
        });

        it("sends exactly one batch for exactly 100 messages, without an empty trailing batch", async () => {
            vi.mocked(kafkaProducer.producer.sendBatch).mockResolvedValue([]);

            await MessageRepository.produce(
                Readable.from(
                    Array.from({ length: 100 }, (_, index) => ({
                        id: `ID-${index}`,
                        status: "IN_TRANSIT",
                    })),
                ),
            );

            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledTimes(1);
            expect(
                vi.mocked(kafkaProducer.producer.sendBatch).mock.calls[0][0]
                    .topicMessages![0].messages,
            ).toHaveLength(100);
        });

        it("does not send anything when the source is empty", async () => {
            await expect(
                MessageRepository.produce(Readable.from([])),
            ).resolves.toBeUndefined();

            expect(kafkaProducer.producer.sendBatch).not.toHaveBeenCalled();
        });

        it("rejects with the Kafka error and stops sending subsequent batches", async () => {
            const brokerError = new Error("broker down");
            vi.mocked(kafkaProducer.producer.sendBatch)
                .mockResolvedValueOnce([])
                .mockRejectedValueOnce(brokerError);

            await expect(
                MessageRepository.produce(
                    Readable.from(
                        Array.from({ length: 250 }, (_, index) => ({
                            id: `ID-${index}`,
                            status: "IN_TRANSIT",
                        })),
                    ),
                ),
            ).rejects.toThrow(brokerError);

            expect(kafkaProducer.producer.sendBatch).toHaveBeenCalledTimes(2);
        });

        it("waits for a batch to be acknowledged before sending the next one", async () => {
            const sendEvents: string[] = [];
            vi.mocked(kafkaProducer.producer.sendBatch).mockImplementation(
                async () => {
                    sendEvents.push("start");
                    await new Promise(resolve => setImmediate(resolve));
                    sendEvents.push("end");
                    return [];
                },
            );

            await MessageRepository.produce(
                Readable.from(
                    Array.from({ length: 250 }, (_, index) => ({
                        id: `ID-${index}`,
                        status: "IN_TRANSIT",
                    })),
                ),
            );

            expect(sendEvents).toEqual([
                "start",
                "end",
                "start",
                "end",
                "start",
                "end",
            ]);
        });
    });
});
