export class InvalidFeedError extends Error {
    readonly code: string = "INVALID_FEED_ERR";
    readonly value: { line: number; message: string };
    constructor(line: number, message: string) {
        super("The file is invalid");
        this.value = { line, message };
    }
}
