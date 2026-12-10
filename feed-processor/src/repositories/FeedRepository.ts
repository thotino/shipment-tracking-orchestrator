import { parse } from "csv-parse";
import { createReadStream } from "node:fs";
import { Readable, pipeline } from "node:stream";
import { InvalidFeedError } from "../errors/InvalidFeedError";

export default class FeedRepository {
    static async *validateFeed(
        source: Readable,
    ): AsyncGenerator<Record<string, string>> {
        let lineNumber = 1;
        let headers: string[] | null = null;
        for await (const line of source) {
            if (lineNumber === 1 && headers === null) {
                headers = Array.from(line);
                if (
                    headers.some(
                        col =>
                            typeof col !== "string" || col.trim().length === 0,
                    )
                ) {
                    throw new InvalidFeedError(lineNumber, "Empty columns");
                }
                const headersAsSet = new Set(headers);
                if (headersAsSet.size !== headers.length) {
                    throw new InvalidFeedError(
                        lineNumber,
                        "Duplicate header columns",
                    );
                }
                if (!headersAsSet.has("id_expedition")) {
                    throw new InvalidFeedError(
                        lineNumber,
                        "Missing identifier column in headers",
                    );
                }
                lineNumber++;
                continue;
            }
            const record = Object.fromEntries(
                headers!.map((column, index) => [column, line[index]]),
            );
            if (
                record["id_expedition"] == null ||
                record["id_expedition"]?.trim().length === 0
            ) {
                throw new InvalidFeedError(
                    lineNumber,
                    "Missing identifier value in line",
                );
            }
            lineNumber++;
            yield record;
        }
        if (!Array.isArray(headers)) {
            throw new InvalidFeedError(lineNumber, "Empty file");
        }
        if (lineNumber === 2) {
            throw new InvalidFeedError(lineNumber, "No data rows");
        }
    }
    static async *getFeedItems(filePath: string) {
        const feedFile = createReadStream(filePath);
        const parser = pipeline(
            feedFile,
            parse({ delimiter: ";", skip_empty_lines: true }),
            () => {},
        );
        for await (const record of FeedRepository.validateFeed(parser)) {
            yield { ...record, id: record.id_expedition };
        }
    }
}
