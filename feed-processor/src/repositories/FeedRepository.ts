import { parse } from "csv-parse";
import { createReadStream } from "node:fs";

export default class FeedRepository {
    static async *getFeedItems(filePath: string) {
        const feedFile = createReadStream(filePath);
        const parser = feedFile.pipe(parse({ delimiter: ";", columns: true }));
        for await (const record of parser) {
            yield { id: record.id_expedition, ...record };
        }
    }
}
