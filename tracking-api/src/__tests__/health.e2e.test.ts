import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../AppModule.js";

describe("GET /health (e2e)", () => {
    let app: INestApplication;
    let baseUrl: string;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({
            imports: [AppModule],
        }).compile();

        app = moduleRef.createNestApplication({ logger: false });
        await app.listen(0);
        baseUrl = await app.getUrl();
    });

    afterAll(async () => {
        await app.close();
    });

    it("responds 200 with an ok status", async () => {
        const response = await fetch(`${baseUrl}/health`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: "ok" });
    });
});
