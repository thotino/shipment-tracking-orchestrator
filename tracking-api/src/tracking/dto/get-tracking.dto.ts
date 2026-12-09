import { Transform, Type } from "class-transformer";
import {
    IsInt,
    IsString,
    IsOptional,
    Max,
    Min,
    IsNotEmpty,
    MaxLength,
} from "class-validator";
import { SearchTrackingRequest } from "../repositories/tracking.repository";

export class SearchTrackingQueryDto {
    @IsString()
    @IsOptional()
    @MaxLength(256)
    @Transform(({ value }) => {
        if (typeof value === "string") {
            const trimmedValue = value.trim();
            if (trimmedValue.length === 0) return null;
            return trimmedValue;
        }
        return value;
    })
    declare q?: string;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(0)
    offset: number = 0;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(100)
    limit: number = 20;

    toSearchRequest() {
        const searchRequest: SearchTrackingRequest = {
            from: this.offset,
            size: this.limit,
            keywords: this.q,
        };
        return searchRequest;
    }
}

export class TrackingIdParamDto {
    @IsString()
    @IsNotEmpty()
    declare id: string;
}
