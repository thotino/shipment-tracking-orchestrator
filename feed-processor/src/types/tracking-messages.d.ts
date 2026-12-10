export interface EventEnvelope<T> {
    metadata: {
        messageId: string;
        occuredAt: string;
    };
    body: T;
}
export interface ShipmentTrackingMessage {
    id: string;
    [k: string]: unknown;
}
export type ShipmentTrackingMessageForIndexation =
    EventEnvelope<ShipmentTrackingMessage>;
