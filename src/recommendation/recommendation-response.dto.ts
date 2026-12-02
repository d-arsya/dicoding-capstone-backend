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

export class RecommendedMenuDto {
  @ApiProperty({ format: 'uuid' }) menuItemId!: string;
  @ApiProperty({
    enum: [
      'kurasi',
      'pembelian_bersama',
      'kategori',
      'terlaris',
      'andalan',
      'terlaris_cadangan',
    ],
    description: 'Dasar teks alasan di kartu (rencana-rekomendasi.md 4.3)',
  })
  source!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Menu acuan untuk alasan "Cocok dengan ..."',
  })
  anchor!: string | null;
}

export class RecommendationResponseDto {
  @ApiProperty({ format: 'uuid', description: 'Dipakai untuk mencatat event' })
  requestId!: string;
  @ApiProperty({ description: 'Sesi kelompok pembanding: daftar kosong' })
  holdout!: boolean;
  @ApiProperty({ enum: ['pagi', 'siang', 'sore', 'malam'] }) mealTime!: string;
  @ApiProperty({ type: [RecommendedMenuDto] }) items!: RecommendedMenuDto[];
}

export class RecommendationEventsResponseDto {
  @ApiProperty({
    description: 'Event baru yang tercatat (ulangan tidak dihitung)',
  })
  recorded!: number;
}
