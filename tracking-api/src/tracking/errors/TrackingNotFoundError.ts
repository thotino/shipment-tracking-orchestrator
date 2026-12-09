export class TrackingNotFoundError extends Error {
    code: string = "TRACKING_NOT_FOUND_ERROR";
    value: { id: string };
    constructor(id: string) {
        super("The tracking instance is not found");
        this.value = { id };
    }
}
