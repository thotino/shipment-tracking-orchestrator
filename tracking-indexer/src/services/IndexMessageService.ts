import TrackingIndexRepository from "../repositories/TrackingIndexRepository";
import TrackingMessageRepository from "../repositories/TrackingMessageRepository";

export default class IndexMessageService {
    static async exec() {
        const indexName = `shipment-tracking-${Date.now()}`;
        await TrackingIndexRepository.createIndexWithMeta(indexName, {
            mapping: null,
            settings: null,
        });
        const messagesGen = TrackingMessageRepository.start(controller.signal);
        for await (const messagesBatch of messagesGen) {
            await TrackingIndexRepository.bulkIndex(
                indexName,
                messagesBatch.documents,
            );
            await TrackingMessageRepository.ackBatch(messagesBatch.positions);
        }
    }
}
