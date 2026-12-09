import { Transform, Type } from "class-transformer";
import {
    IsInt,
    IsString,
    IsOptional,
    Max,
    Min,
    IsNotEmpty,
    MaxLength,
    ValidatorConstraintInterface,
    ValidationArguments,
    Validate,
} from "class-validator";
import type { SearchTrackingRequest } from "../../types/search-tracking";

const MAX_RESULT_WINDOW = 10_000;
class MaxResultWindowConstraint implements ValidatorConstraintInterface {
    validate(
        value: unknown,
        validationArguments?: ValidationArguments,
    ): boolean {
        const { offset, limit } =
            validationArguments?.object as SearchTrackingQueryDto;
        return offset + limit <= MAX_RESULT_WINDOW;
    }
    defaultMessage(): string {
        return `offset + limit must not exceed ${MAX_RESULT_WINDOW}`;
    }
}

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
    declare q: string;

    @Type(() => Number)
    @IsOptional()
    @IsInt()
    @Min(0)
    @Validate(MaxResultWindowConstraint)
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
