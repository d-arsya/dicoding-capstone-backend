import { ApiProperty } from '@nestjs/swagger';
import type {
  HalalStatus,
  RestaurantFacility,
} from '../restaurant/entities/restaurant-info.entity.js';
import {
  ClosureDto,
  WeeklyHoursDto,
} from '../restaurant/restaurant-response.dto.js';
import {
  HALAL_STATUSES,
  RESTAURANT_FACILITIES,
} from '../restaurant/restaurant.schemas.js';

export class ChatSessionResponseDto {
  @ApiProperty({ description: 'JWT ES256 untuk layanan chatbot' })
  token!: string;
  @ApiProperty({ format: 'uuid' }) sessionId!: string;
  @ApiProperty() expiresAt!: string;
}

export class ChatHistoryMessageDto {
  @ApiProperty({ enum: ['pengguna', 'asisten'] })
  peran!: 'pengguna' | 'asisten';
  @ApiProperty()
  teks!: string;
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        judul: { type: 'string' },
        menuItemIds: { type: 'array', items: { type: 'string' } },
      },
    },
  })
  kartu!: Array<{ judul: string; menuItemIds: string[] }>;
}

export class ChatHistoryResponseDto {
  @ApiProperty({ type: [ChatHistoryMessageDto] })
  pesan!: ChatHistoryMessageDto[];
}

export class ChatbotOptionChoiceDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ example: 2000 }) priceDelta!: number;
}

export class ChatbotOptionGroupDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() minSelections!: number;
  @ApiProperty() maxSelections!: number;
  @ApiProperty({ type: [ChatbotOptionChoiceDto] })
  choices!: ChatbotOptionChoiceDto[];
}

export class ChatbotMenuItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ example: 25000 }) price!: number;
  @ApiProperty() effectiveAvailable!: boolean;
  @ApiProperty({ type: [ChatbotOptionGroupDto] })
  optionGroups!: ChatbotOptionGroupDto[];
}

export class ChatbotCategoryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: [ChatbotMenuItemDto] }) items!: ChatbotMenuItemDto[];
}

export class ChatbotWifiDto {
  @ApiProperty() ssid!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'null bila password disembunyikan pemilik',
  })
  password!: string | null;
  @ApiProperty() passwordHidden!: boolean;
}

export class ChatbotReservationDto {
  @ApiProperty({ type: Boolean, nullable: true }) accepted!: boolean | null;
  @ApiProperty({ type: String, nullable: true }) contact!: string | null;
  @ApiProperty() note!: string;
}

export class ChatbotPoliciesDto {
  @ApiProperty({ enum: HALAL_STATUSES }) halal!: HalalStatus;
  @ApiProperty({ type: Boolean, nullable: true }) takeaway!: boolean | null;
  @ApiProperty({ type: Boolean, nullable: true }) outsideFood!: boolean | null;
  @ApiProperty() note!: string;
}

export class ChatbotRestaurantInfoDto {
  @ApiProperty({ type: WeeklyHoursDto }) weeklyHours!: WeeklyHoursDto;
  @ApiProperty({
    type: [ClosureDto],
    description: 'Libur khusus 30 hari ke depan',
  })
  upcomingClosures!: ClosureDto[];
  @ApiProperty({ type: ChatbotWifiDto, nullable: true })
  wifi!: ChatbotWifiDto | null;
  @ApiProperty({ type: ChatbotReservationDto })
  reservation!: ChatbotReservationDto;
  @ApiProperty({ type: ChatbotPoliciesDto }) policies!: ChatbotPoliciesDto;
  @ApiProperty({ enum: RESTAURANT_FACILITIES, isArray: true })
  facilities!: RestaurantFacility[];
  @ApiProperty() facilityNote!: string;
}

export class ChatbotOpeningStatusDto {
  @ApiProperty({ description: 'false bila jam buka belum diisi' })
  configured!: boolean;
  @ApiProperty({ type: Boolean, nullable: true }) isOpen!: boolean | null;
  @ApiProperty({ example: '2026-11-23T18:30:00+07:00' }) localNow!: string;
  @ApiProperty({ type: String, nullable: true }) closesAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) nextOpenAt!: string | null;
  @ApiProperty({
    type: String,
    enum: ['closure', 'outside_hours'],
    nullable: true,
  })
  reason!: 'closure' | 'outside_hours' | null;
  @ApiProperty({ type: String, nullable: true }) closureNote!: string | null;
}

export class ChatbotTenantDto {
  @ApiProperty() name!: string;
  @ApiProperty() city!: string;
  @ApiProperty() timezone!: string;
  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        method: { type: 'string', enum: ['cash', 'qris'] },
        enabled: { type: 'boolean' },
      },
    },
  })
  paymentMethods!: Array<{ method: 'cash' | 'qris'; enabled: boolean }>;
  @ApiProperty() priceIncludesTax!: false;
  @ApiProperty({ example: 1100 }) taxRateBps!: number;
  @ApiProperty({ description: 'Catatan lain dari pemilik (teks bebas)' })
  knowledge!: string;
  @ApiProperty({ type: ChatbotRestaurantInfoDto })
  info!: ChatbotRestaurantInfoDto;
  @ApiProperty({ type: ChatbotOpeningStatusDto })
  openingStatus!: ChatbotOpeningStatusDto;
}

export class ChatbotTableDto {
  @ApiProperty({ example: 'M01' }) code!: string;
  @ApiProperty({ example: 'Meja 01' }) name!: string;
}

export class ChatbotContextResponseDto {
  @ApiProperty() generatedAt!: string;
  @ApiProperty({ type: ChatbotTenantDto }) tenant!: ChatbotTenantDto;
  @ApiProperty({ type: ChatbotTableDto }) table!: ChatbotTableDto;
  @ApiProperty({ type: [ChatbotCategoryDto] })
  categories!: ChatbotCategoryDto[];
  @ApiProperty({
    type: [String],
    description:
      'Id menu terlaris 30 hari yang tersedia; kosong bila data belum cukup',
  })
  bestSellers!: string[];
}
