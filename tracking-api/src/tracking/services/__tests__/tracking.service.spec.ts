import { describe, beforeEach, it, expect, vi } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";

vi.mock("../../repositories/tracking.repository");

import { TrackingService } from "../tracking.service";
import { TrackingRepository } from "../../repositories/tracking.repository";
import type TrackingStoreConnector from "../../../connectors/TrackingStoreConnector";
import { Tracking } from "../../entities/tracking.entity";
import { TrackingNotFoundError } from "../../errors/TrackingNotFoundError";

describe("TrackingService", () => {
    let service: TrackingService;
    let repository: TrackingRepository;

    beforeEach(async () => {
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                TrackingService,
                {
                    provide: TrackingRepository,
                    useValue: new TrackingRepository(
                        {} as TrackingStoreConnector,
                    ),
                },
            ],
        }).compile();

        service = module.get<TrackingService>(TrackingService);
        repository = module.get<TrackingRepository>(TrackingRepository);
    });

    describe("findAll", () => {
        it("should delegate the search request to the repository and return its page", async () => {
            const t1 = new Tracking("tracking-1", { status: "IN_TRANSIT" });
            const t2 = new Tracking("tracking-2", { status: "DELIVERED" });
            const page = { total: 42, items: [t1, t2] };
            vi.mocked(repository.findAll).mockResolvedValueOnce(page);

            const result = await service.findAll({
                keywords: "colis",
                from: 10,
                size: 20,
            });

            expect(repository.findAll).toHaveBeenCalledTimes(1);
            expect(repository.findAll).toHaveBeenCalledWith({
                keywords: "colis",
                from: 10,
                size: 20,
            });
            expect(result).toEqual(page);
        });

        it("should propagate a technical error raised by the repository", async () => {
            const technicalError = new Error("ES down");
            vi.mocked(repository.findAll).mockRejectedValueOnce(technicalError);

            const error = await service
                .findAll({ keywords: null, from: 0, size: 20 })
                .catch(e => e);

            expect(error).toEqual(technicalError);
        });
    });

    describe("findOne", () => {
        it("should return the tracking found by the repository", async () => {
            const tracking = new Tracking("abc", {
                status: "IN_TRANSIT",
                carrier: "UPS",
            });
            vi.mocked(repository.findById).mockResolvedValueOnce(tracking);

            const result = await service.findOne("abc");

            expect(repository.findById).toHaveBeenCalledTimes(1);
            expect(repository.findById).toHaveBeenCalledWith("abc");
            expect(result).toEqual(tracking);
        });

        it("should throw a TrackingNotFoundError when the repository returns null", async () => {
            vi.mocked(repository.findById).mockResolvedValueOnce(null);

            const error = await service.findOne("abc").catch(e => e);

            expect(error).toBeInstanceOf(TrackingNotFoundError);
            expect(error.code).toEqual("TRACKING_NOT_FOUND_ERROR");
            expect(error.value).toEqual({ id: "abc" });
        });

        it("should propagate a technical error without converting it into a TrackingNotFoundError", async () => {
            const technicalError = new Error("ES down");
            vi.mocked(repository.findById).mockRejectedValueOnce(
                technicalError,
            );

            const error = await service.findOne("abc").catch(e => e);

            expect(error).toEqual(technicalError);
            expect(error).not.toBeInstanceOf(TrackingNotFoundError);
        });
    });
});
