import { ErrorCause } from "@elastic/elasticsearch/lib/api/types";
import { trackingStoreConnector } from "../connectors";
import { ShipmentTrackingMessage } from "../types/tracking-data";

import type { estypes } from "@elastic/elasticsearch";

export interface IndexWithAliases {
    name: string;
    aliases: string[];
    createdAt: number;
}

export type AliasAction = estypes.IndicesUpdateAliasesAction;

export interface RotationPlan {
    actions: AliasAction[];
    previous: string | null;
    toDelete: string[];
}

export default class TrackingIndexRepository {
    static async getIndicesWithAliases(
        pattern: string,
    ): Promise<IndexWithAliases[]> {
        const response = await trackingStoreConnector.client.indices.get({
            index: pattern,
            expand_wildcards: "open",
            filter_path: ["*.aliases", "*.settings.index.creation_date"],
        });
        return Object.entries(response)
            .map(([name, { aliases, settings }]) => ({
                name,
                aliases: Object.keys(aliases ?? {}),
                createdAt: Number(settings?.index?.creation_date),
            }))
            .sort((a, b) => b.createdAt - a.createdAt);
    }
    static async swapAliases(actions: AliasAction[]) {
        if (actions.length === 0) {
            return;
        }
        await trackingStoreConnector.client.indices.updateAliases({ actions });
    }
    static async deleteIndices(indexNames: string[]) {
        if (indexNames.length === 0) {
            return;
        }
        await trackingStoreConnector.client.indices.delete({
            index: indexNames,
        });
    }
    static async flushIndex(indexName: string) {
        return await trackingStoreConnector.client.indices.flush({
            index: indexName,
        });
    }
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
