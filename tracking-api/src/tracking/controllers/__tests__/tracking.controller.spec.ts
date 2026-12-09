import { describe, beforeEach, it, expect, vi } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import type { Response } from "express";

vi.mock("../../services/tracking.service");

import { TrackingController } from "../tracking.controller";
import { TrackingService } from "../../services/tracking.service";
import type { TrackingRepository } from "../../repositories/tracking.repository";
import {
    SearchTrackingQueryDto,
    TrackingIdParamDto,
} from "../../dto/get-tracking.dto";
import { Tracking } from "../../entities/tracking.entity";
import { TrackingNotFoundError } from "../../errors/TrackingNotFoundError";

describe("TrackingController", () => {
    let controller: TrackingController;
    let service: TrackingService;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            controllers: [TrackingController],
            providers: [
                {
                    provide: TrackingService,
                    useValue: new TrackingService({} as TrackingRepository),
                },
            ],
        }).compile();

        controller = module.get<TrackingController>(TrackingController);
        service = module.get<TrackingService>(TrackingService);
    });

    describe("findAll", () => {
        it("should call the service with default pagination when the query is empty and return the items", async () => {
            const t1 = new Tracking("tracking-1", { status: "IN_TRANSIT" });
            const t2 = new Tracking("tracking-2", { status: "DELIVERED" });
            vi.mocked(service.findAll).mockResolvedValueOnce({
                total: 2,
                items: [t1, t2],
            });
            const query = new SearchTrackingQueryDto();
            const res = { setHeader: vi.fn() } as unknown as Response;

            const result = await controller.findAll(query, res);

            expect(service.findAll).toHaveBeenCalledTimes(1);
            expect(service.findAll).toHaveBeenCalledWith({
                from: 0,
                size: 20,
                keywords: undefined,
            });
            expect(result).toEqual([t1, t2]);
        });

        it("should convert the query parameters into a search request", async () => {
            vi.mocked(service.findAll).mockResolvedValueOnce({
                total: 0,
                items: [],
            });
            const query = Object.assign(new SearchTrackingQueryDto(), {
                q: "colis",
                offset: 40,
                limit: 10,
            });
            const res = { setHeader: vi.fn() } as unknown as Response;

            await controller.findAll(query, res);

            expect(service.findAll).toHaveBeenCalledWith({
                from: 40,
                size: 10,
                keywords: "colis",
            });
        });

        it("should set the content-range header from offset, items count and total when items are found", async () => {
            const items = [
                new Tracking("tracking-10", { status: "IN_TRANSIT" }),
                new Tracking("tracking-11", { status: "IN_TRANSIT" }),
                new Tracking("tracking-12", { status: "DELIVERED" }),
                new Tracking("tracking-13", { status: "DELIVERED" }),
                new Tracking("tracking-14", { status: "PENDING" }),
            ];
            vi.mocked(service.findAll).mockResolvedValueOnce({
                total: 42,
                items,
            });
            const query = Object.assign(new SearchTrackingQueryDto(), {
                offset: 10,
            });
            const res = { setHeader: vi.fn() } as unknown as Response;

            const result = await controller.findAll(query, res);

            expect(res.setHeader).toHaveBeenCalledTimes(1);
            expect(res.setHeader).toHaveBeenCalledWith(
                "content-range",
                "items 10-14/42",
            );
            expect(result).toEqual(items);
            expect(result).not.toHaveProperty("total");
        });

        it.each([
            { offset: 0, total: 0, expected: "items */0" },
            { offset: 100, total: 42, expected: "items */42" },
        ])(
            "should set the content-range header to '$expected' when no item is found (offset=$offset, total=$total)",
            async ({ offset, total, expected }) => {
                vi.mocked(service.findAll).mockResolvedValueOnce({
                    total,
                    items: [],
                });
                const query = Object.assign(new SearchTrackingQueryDto(), {
                    offset,
                });
                const res = { setHeader: vi.fn() } as unknown as Response;

                const result = await controller.findAll(query, res);

                expect(res.setHeader).toHaveBeenCalledWith(
                    "content-range",
                    expected,
                );
                expect(result).toEqual([]);
            },
        );

        it("should propagate the service error without setting the content-range header", async () => {
            const error = new Error("ES down");
            vi.mocked(service.findAll).mockRejectedValueOnce(error);
            const query = new SearchTrackingQueryDto();
            const res = { setHeader: vi.fn() } as unknown as Response;

            await expect(controller.findAll(query, res)).rejects.toBe(error);
            expect(res.setHeader).not.toHaveBeenCalled();
        });
    });

    describe("findOne", () => {
        it("should call the service with the id and return the tracking instance", async () => {
            const tracking = new Tracking("abc", { status: "IN_TRANSIT" });
            vi.mocked(service.findOne).mockResolvedValueOnce(tracking);
            const params = Object.assign(new TrackingIdParamDto(), {
                id: "abc",
            });

            const result = await controller.findOne(params);

            expect(service.findOne).toHaveBeenCalledTimes(1);
            expect(service.findOne).toHaveBeenCalledWith("abc");
            expect(result).toBe(tracking);
        });

        it("should throw a NotFoundException with a 404 status when the tracking is not found", async () => {
            vi.mocked(service.findOne).mockRejectedValueOnce(
                new TrackingNotFoundError("abc"),
            );
            const params = Object.assign(new TrackingIdParamDto(), {
                id: "abc",
            });

            const error = await controller.findOne(params).catch(e => e);

            expect(error).toBeInstanceOf(NotFoundException);
            expect(error.getStatus()).toBe(404);
        });

        it("should build the 404 response body from the TrackingNotFoundError message and code", async () => {
            vi.mocked(service.findOne).mockRejectedValueOnce(
                new TrackingNotFoundError("abc"),
            );
            const params = Object.assign(new TrackingIdParamDto(), {
                id: "abc",
            });

            const error = await controller.findOne(params).catch(e => e);

            expect(error.getResponse()).toEqual({
                message: "The tracking instance is not found",
                error: "TRACKING_NOT_FOUND_ERROR",
                statusCode: 404,
            });
        });

        it("should propagate a technical service error as is", async () => {
            const error = new Error("ES down");
            vi.mocked(service.findOne).mockRejectedValueOnce(error);
            const params = Object.assign(new TrackingIdParamDto(), {
                id: "abc",
            });

            const rejection = await controller.findOne(params).catch(e => e);

            expect(rejection).toBe(error);
            expect(rejection).not.toBeInstanceOf(NotFoundException);
        });
    });
});
