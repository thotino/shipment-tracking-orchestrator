import TrackingIndexRepository from "../repositories/TrackingIndexRepository";
import TrackingMessageRepository from "../repositories/TrackingMessageRepository";

export default class IndexMessageService {
    static async exec(signal: AbortSignal) {
        const indexName = `shipment-tracking-${Date.now()}`;
        await TrackingIndexRepository.createIndexWithMeta(indexName, {
            mapping: null,
            settings: null,
        });
        const messagesGen = TrackingMessageRepository.start(signal);
        for await (const messagesBatch of messagesGen) {
            await TrackingIndexRepository.bulkIndex(
                indexName,
                messagesBatch.documents,
            );
            TrackingMessageRepository.ackBatch(messagesBatch.positions);
        }
    }
}
