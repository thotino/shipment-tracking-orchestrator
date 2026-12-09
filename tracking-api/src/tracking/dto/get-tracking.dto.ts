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

export class SearchTrackingQueryDto {
    @IsString()
    @IsOptional()
    @MaxLength(256)
    @Transform(({ value }) =>
        typeof value === "string" ? value.trim() : value,
    )
    declare q: string;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(0)
    declare offset: number;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(1)
    @Max(100)
    declare limit: number;
}

export class TrackingIdParamDto {
    @IsString()
    @IsNotEmpty()
    declare id: string;
}
