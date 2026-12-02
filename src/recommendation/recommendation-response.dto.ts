import { ApiProperty } from '@nestjs/swagger';
import { RECOMMENDATION_ROLES } from './recommendation.schemas.js';

export class RecommendationCategoryRoleDto {
  @ApiProperty({ format: 'uuid' }) categoryId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: RECOMMENDATION_ROLES }) role!: string;
  @ApiProperty({ description: 'false bila masih memakai peran bawaan' })
  configured!: boolean;
}

export class RecommendationMenuSettingDto {
  @ApiProperty({ format: 'uuid' }) menuItemId!: string;
  @ApiProperty() featured!: boolean;
  @ApiProperty({ type: [String], description: 'Urut sesuai prioritas' })
  companionIds!: string[];
}

export class RecommendationSettingsResponseDto {
  @ApiProperty({ type: [RecommendationCategoryRoleDto] })
  categories!: RecommendationCategoryRoleDto[];
  @ApiProperty({ type: [String], description: 'Menu Andalan' })
  featuredIds!: string[];
  @ApiProperty({ type: [RecommendationMenuSettingDto] })
  menus!: RecommendationMenuSettingDto[];
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Nama menu Andalan, menu acuan, dan pendampingnya per id',
  })
  menuNames!: Record<string, string>;
}
