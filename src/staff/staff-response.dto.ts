import { ApiProperty } from '@nestjs/swagger';
import { UserRole, UserStatus } from '../auth/auth.types.js';
import { ApiMetaDto } from '../common/api-response.dto.js';

export class StaffResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'email' })
  email!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ enum: UserRole })
  role!: UserRole;

  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class StaffListResponseDto {
  @ApiProperty({ type: [StaffResponseDto] })
  data!: StaffResponseDto[];

  @ApiProperty({ type: ApiMetaDto })
  meta!: ApiMetaDto;
}

export class StaffActionResponseDto {
  @ApiProperty({ example: true })
  reset!: boolean;
}
