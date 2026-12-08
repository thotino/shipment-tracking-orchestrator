import { Type } from "class-transformer";
import { IsInt, IsString, IsOptional, Max, Min } from "class-validator";

export class GetTrackingDto {
    @IsString()
    @IsOptional()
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
