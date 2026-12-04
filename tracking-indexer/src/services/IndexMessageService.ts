import { logger } from "../logger";
import TrackingIndexRepository from "../repositories/TrackingIndexRepository";
import TrackingMessageRepository from "../repositories/TrackingMessageRepository";
import AliasRotationService from "./AliasRotationService";

export default class IndexMessageService {
    static async #fillIndex(indexName: string, signal: AbortSignal) {
        await TrackingIndexRepository.createIndexWithMeta(indexName, {
            mapping: null,
            settings: null,
        });
        await TrackingMessageRepository.prepare();
        const messagesGen = TrackingMessageRepository.start(signal);
        for await (const messagesBatch of messagesGen) {
            await TrackingIndexRepository.bulkIndex(
                indexName,
                messagesBatch.documents,
            );
            TrackingMessageRepository.ackBatch(messagesBatch.positions);
        }
        await TrackingIndexRepository.flushIndex(indexName);
    }
    static async #discardIndex(indexName: string) {
        await TrackingIndexRepository.deleteIndices([indexName]);
    }
    static async exec(signal: AbortSignal) {
        const indexName = `shipment-tracking-${Date.now()}`;
        try {
            await IndexMessageService.#fillIndex(indexName, signal);
        } catch (error) {
            logger.error(error);
            await IndexMessageService.#discardIndex(indexName);
        }
        await AliasRotationService.rotate(indexName, {
            keep: 2,
            pattern: "shipment-tracking-*",
        });
    }
}
