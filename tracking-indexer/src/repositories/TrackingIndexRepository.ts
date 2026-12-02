import { ErrorCause } from "@elastic/elasticsearch/lib/api/types";
import { trackingStoreConnector } from "../connectors";
import { ShipmentTrackingMessage } from "../types/tracking-data";

export default class TrackingIndexRepository {
    static async createIndexWithMeta(
        indexName: string,
        { mapping, settings }: { mapping: object; settings: object },
    ) {
        await trackingStoreConnector.client.indices.create({
            index: indexName,
            settings: { number_of_shards: 1 },
        });
        if (settings != null) {
            await trackingStoreConnector.client.indices.close({
                index: indexName,
            });
            await trackingStoreConnector.client.indices.putSettings({
                index: indexName,
                settings,
            });
            await trackingStoreConnector.client.indices.open({
                index: indexName,
            });
        }
        if (mapping != null) {
            await trackingStoreConnector.client.indices.putMapping({
                index: indexName,
                ...mapping,
            });
        }
    }
    static #chainESErrors(esError: ErrorCause): Error {
        const message = `[${esError.type}] ${esError.reason}`;
        const cause =
            esError.caused_by != null
                ? TrackingIndexRepository.#chainESErrors(esError.caused_by)
                : undefined;
        return new Error(message, { cause });
    }
    static async bulkIndex(
        indexName: string,
        documents: ShipmentTrackingMessage[],
    ) {
        if (documents.length === 0) return;
        const response = await trackingStoreConnector.client.bulk({
            index: indexName,
            body: documents.flatMap(doc => [
                { index: { _index: indexName, _id: doc.id } },
                doc,
            ]),
        });
        if (response.errors) {
            const errors = response.items
                .filter(item => item.index?.error != null)
                .map(item =>
                    TrackingIndexRepository.#chainESErrors(item.index!.error!),
                );
            throw new AggregateError(errors, "Error in bulk indexing");
        }
        return response;
    }
}
