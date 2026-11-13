export async function* batchify<T>(
    items: Iterable<T> | AsyncIterable<T>,
    batchSize: number = 100,
) {
    const batch = [];

    for await (const item of items) {
        batch.push(item);
        if (batch.length >= batchSize) {
            yield batch.splice(0);
        }
    }

    if (batch.length > 0) {
        yield batch.splice(0);
    }
}
