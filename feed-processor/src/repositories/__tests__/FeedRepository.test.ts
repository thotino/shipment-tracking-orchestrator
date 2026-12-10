import { describe, expect, it } from "vitest";
import path from "node:path";
import { Readable } from "node:stream";

import { InvalidFeedError } from "../../errors/InvalidFeedError";
import FeedRepository from "../FeedRepository";

describe("FeedRepository", () => {
    describe("validateFeed", () => {
        it("yields one record per data row, keyed by header columns, preserving order and values", async () => {
            const records = await Array.fromAsync(
                FeedRepository.validateFeed(
                    Readable.from([
                        ["id_expedition", "statut", "poids_kg"],
                        ["EXP-0001", "Livrée", "17.59"],
                        ["EXP-0002", "Préparée", " 12.07 "],
                    ]),
                ),
            );

            expect(records).toEqual([
                {
                    id_expedition: "EXP-0001",
                    statut: "Livrée",
                    poids_kg: "17.59",
                },
                {
                    id_expedition: "EXP-0002",
                    statut: "Préparée",
                    poids_kg: " 12.07 ",
                },
            ]);
        });

        it("rejects with InvalidFeedError and yields nothing when the source is empty", async () => {
            const records: Record<string, string>[] = [];
            let caughtError: unknown;
            try {
                for await (const record of FeedRepository.validateFeed(
                    Readable.from([]),
                )) {
                    records.push(record);
                }
            } catch (error) {
                caughtError = error;
            }

            expect(records).toEqual([]);
            expect(caughtError).toBeInstanceOf(InvalidFeedError);
        });

        it("rejects with InvalidFeedError when the source only contains the header", async () => {
            await expect(
                Array.fromAsync(
                    FeedRepository.validateFeed(
                        Readable.from([["id_expedition", "statut"]]),
                    ),
                ),
            ).rejects.toBeInstanceOf(InvalidFeedError);
        });

        it.each([
            { label: "empty", header: ["id_expedition", ""] },
            { label: "whitespace-only", header: ["id_expedition", "  "] },
        ])(
            "rejects with InvalidFeedError on line 1 and yields nothing when a header cell is $label",
            async ({ header }) => {
                const records: Record<string, string>[] = [];
                let caughtError: unknown;
                try {
                    for await (const record of FeedRepository.validateFeed(
                        Readable.from([header, ["EXP-0001", "Livrée"]]),
                    )) {
                        records.push(record);
                    }
                } catch (error) {
                    caughtError = error;
                }

                expect(records).toEqual([]);
                expect(caughtError).toBeInstanceOf(InvalidFeedError);
                expect(caughtError.value).toMatchObject({ line: 1 });
            },
        );

        it("rejects with InvalidFeedError on line 1 and yields nothing when the header has duplicate columns", async () => {
            const records: Record<string, string>[] = [];
            let caughtError: unknown;
            try {
                for await (const record of FeedRepository.validateFeed(
                    Readable.from([
                        ["id_expedition", "statut", "statut"],
                        ["EXP-0001", "Livrée", "Préparée"],
                    ]),
                )) {
                    records.push(record);
                }
            } catch (error) {
                caughtError = error;
            }

            expect(records).toEqual([]);
            expect(caughtError).toBeInstanceOf(InvalidFeedError);
            expect(caughtError.value).toMatchObject({ line: 1 });
        });

        it("rejects with InvalidFeedError on line 1 and yields nothing when the id_expedition column is missing", async () => {
            const records: Record<string, string>[] = [];
            let caughtError: unknown;
            try {
                for await (const record of FeedRepository.validateFeed(
                    Readable.from([
                        ["reference", "statut"],
                        ["EXP-0001", "Livrée"],
                    ]),
                )) {
                    records.push(record);
                }
            } catch (error) {
                caughtError = error;
            }

            expect(records).toEqual([]);
            expect(caughtError).toBeInstanceOf(InvalidFeedError);
            expect(caughtError.value).toMatchObject({ line: 1 });
        });

        it.each([
            { label: "empty", invalidId: "" },
            { label: "whitespace-only", invalidId: "  " },
        ])(
            "yields the valid records preceding a row whose id_expedition is $label, then rejects with InvalidFeedError on its line",
            async ({ invalidId }) => {
                const records: Record<string, string>[] = [];
                let caughtError: unknown;
                try {
                    for await (const record of FeedRepository.validateFeed(
                        Readable.from([
                            ["id_expedition", "statut"],
                            ["EXP-0001", "Livrée"],
                            ["EXP-0002", "Préparée"],
                            [invalidId, "En transit"],
                            ["EXP-0004", "Livrée"],
                        ]),
                    )) {
                        records.push(record);
                    }
                } catch (error) {
                    caughtError = error;
                }

                expect(records).toEqual([
                    { id_expedition: "EXP-0001", statut: "Livrée" },
                    { id_expedition: "EXP-0002", statut: "Préparée" },
                ]);
                expect(caughtError).toBeInstanceOf(InvalidFeedError);
                expect(caughtError.value).toMatchObject({ line: 4 });
            },
        );
    });

    describe("getFeedItems", () => {
        it("yields every column as a string plus an id equal to id_expedition, preserving file order", async () => {
            const items = await Array.fromAsync(
                FeedRepository.getFeedItems(
                    path.join(import.meta.dirname, "fixtures", "nominal.csv"),
                ),
            );

            expect(items).toEqual([
                {
                    id: "EXP-0001",
                    id_expedition: "EXP-0001",
                    date_expedition: "2026-07-06",
                    expediteur: "Maison du Vélo",
                    destinataire: "Camille Martin",
                    ville_depart: "Nantes",
                    ville_arrivee: "Lyon",
                    transporteur: "LivraisonPlus",
                    statut: "Livrée",
                    poids_kg: "17.59",
                    code_suivi: "TRK3743184043",
                },
                {
                    id: "EXP-0002",
                    id_expedition: "EXP-0002",
                    date_expedition: "2026-01-04",
                    expediteur: "Café des Alpes",
                    destinataire: "Noah Petit",
                    ville_depart: "Lille",
                    ville_arrivee: "Genève",
                    transporteur: "ColisExpress",
                    statut: "Préparée",
                    poids_kg: "12.07",
                    code_suivi: "TRK4879033422",
                },
            ]);
        });

        it("keeps quoted delimiters, unescapes doubled quotes and decodes UTF-8 accents", async () => {
            const items = await Array.fromAsync(
                FeedRepository.getFeedItems(
                    path.join(import.meta.dirname, "fixtures", "csv-rules.csv"),
                ),
            );

            expect(items).toEqual([
                {
                    id: "EXP-0001",
                    id_expedition: "EXP-0001",
                    expediteur: "Dupont; Fils & Cie",
                    destinataire: 'Le "Grand" Hôtel à Besançon',
                },
            ]);
        });

        it("sets id to id_expedition even when the CSV has its own id column", async () => {
            const items = await Array.fromAsync(
                FeedRepository.getFeedItems(
                    path.join(import.meta.dirname, "fixtures", "id-column.csv"),
                ),
            );

            expect(items).toEqual([
                { id: "EXP-0001", id_expedition: "EXP-0001", statut: "Livrée" },
            ]);
        });

        it("rejects with InvalidFeedError when the header has a duplicate column", async () => {
            await expect(
                Array.fromAsync(
                    FeedRepository.getFeedItems(
                        path.join(
                            import.meta.dirname,
                            "fixtures",
                            "duplicate-column.csv",
                        ),
                    ),
                ),
            ).rejects.toThrow(InvalidFeedError);
        });

        it("rejects with InvalidFeedError when the file is empty", async () => {
            await expect(
                Array.fromAsync(
                    FeedRepository.getFeedItems(
                        path.join(import.meta.dirname, "fixtures", "empty.csv"),
                    ),
                ),
            ).rejects.toThrow(InvalidFeedError);
        });

        it("skips blank lines between data rows", async () => {
            const items = await Array.fromAsync(
                FeedRepository.getFeedItems(
                    path.join(
                        import.meta.dirname,
                        "fixtures",
                        "blank-line.csv",
                    ),
                ),
            );

            expect(items).toEqual([
                { id: "EXP-0001", id_expedition: "EXP-0001", statut: "Livrée" },
                {
                    id: "EXP-0002",
                    id_expedition: "EXP-0002",
                    statut: "Préparée",
                },
            ]);
        });

        it("rejects with the csv-parse error when a row has more fields than the header", async () => {
            await expect(
                Array.fromAsync(
                    FeedRepository.getFeedItems(
                        path.join(
                            import.meta.dirname,
                            "fixtures",
                            "extra-column.csv",
                        ),
                    ),
                ),
            ).rejects.toMatchObject({
                code: "CSV_RECORD_INCONSISTENT_FIELDS_LENGTH",
            });
        });

        it("does not throw on call but rejects with ENOENT on iteration when the file does not exist", async () => {
            const feedItems = FeedRepository.getFeedItems(
                path.join(import.meta.dirname, "fixtures", "missing.csv"),
            );

            await expect(Array.fromAsync(feedItems)).rejects.toMatchObject({
                code: "ENOENT",
            });
        });
    });
});
