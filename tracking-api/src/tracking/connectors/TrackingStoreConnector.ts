import { Injectable } from "@nestjs/common";
import { BaseConnectorInterface } from "../../types/connector";
import { Client } from "@elastic/elasticsearch";
export type TrackingStoreConnectorParams = {
    url: string;
};
export default class TrackingStoreConnector implements BaseConnectorInterface {
    readonly client: Client;
    #params: TrackingStoreConnectorParams;
    constructor(params: TrackingStoreConnectorParams) {
        this.#params = params;
        this.client = new Client({
            node: this.#params.url,
        });
    }
    async connect() {
        await this.client.ping();
    }
    async close() {
        await this.client.close();
    }
}
