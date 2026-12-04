import TrackingIndexRepository, {
    AliasAction,
    IndexWithAliases,
    RotationPlan,
} from "../repositories/TrackingIndexRepository";

const LATEST = "latest-shipment-tracking";
const PREVIOUS = "previous-shipment-tracking";

class IndexNotFoundError extends Error {
    constructor() {
        super("ERR_INDEX_NOT_FOUND");
    }
}

export default class AliasRotationService {
    static async #listIndices(pattern: string = "shipment-tracking-*") {
        const indices =
            await TrackingIndexRepository.getIndicesWithAliases(pattern);
        return indices;
    }
    static #findByAlias(indices: IndexWithAliases[], alias: string) {
        return (
            indices.filter(index => index.aliases.includes(alias))[0]?.name ??
            null
        );
    }
    static #buildAliasActions(
        newIndex: string,
        currentLatest: string | null,
        currentPrevious: string | null,
    ): AliasAction[] {
        return [
            ...(currentLatest != null
                ? [{ remove: { index: currentLatest, alias: LATEST } }]
                : []),
            { add: { index: newIndex, alias: LATEST } },
            ...(currentPrevious != null
                ? [{ remove: { index: currentPrevious, alias: PREVIOUS } }]
                : []),
            ...(currentLatest != null
                ? [{ add: { index: currentLatest, alias: PREVIOUS } }]
                : []),
        ];
    }
    static #selectIndicesToDelete(
        indices: IndexWithAliases[],
        protectedNames: string[],
        keep: number,
    ) {
        const protectedIndices = new Set(protectedNames);
        return indices
            .slice(keep)
            .map(index => index.name)
            .filter(name => {
                return !protectedIndices.has(name);
            });
    }
    static #planRotation(
        newIndex: string,
        indices: IndexWithAliases[],
        keep: number,
    ) {
        const currentLatest = AliasRotationService.#findByAlias(
            indices,
            LATEST,
        );
        const currentPrevious = AliasRotationService.#findByAlias(
            indices,
            PREVIOUS,
        );
        const actions = AliasRotationService.#buildAliasActions(
            newIndex,
            currentLatest,
            currentPrevious,
        );
        const toDelete = AliasRotationService.#selectIndicesToDelete(
            indices,
            [newIndex, currentLatest],
            keep,
        );
        return { actions, toDelete, previous: currentLatest };
    }
    static async #applyAliases(actions: AliasAction[]) {
        return await TrackingIndexRepository.swapAliases(actions);
    }
    static async #purge(indicesToDelete: string[]) {
        return await TrackingIndexRepository.deleteIndices(indicesToDelete);
    }
    static async rotate(
        newIndex: string,
        options: { pattern: string; keep: number },
    ) {
        if (!Number.isInteger(options.keep) || options.keep < 2) {
            throw new RangeError("INVALID_KEEP_OPTION_ERR");
        }
        const indices = await AliasRotationService.#listIndices(
            options.pattern,
        );
        const indicesMap = new Map(
            indices.map(index => [index.name, index.aliases]),
        );
        if (!indicesMap.has(newIndex)) {
            throw new IndexNotFoundError();
        }
        if (indicesMap.get(newIndex)?.includes(LATEST)) {
            return null;
        }
        const plan: RotationPlan = AliasRotationService.#planRotation(
            newIndex,
            indices,
            options.keep,
        );
        await AliasRotationService.#applyAliases(plan.actions);
        await AliasRotationService.#purge(plan.toDelete);
        return plan;
    }
}
