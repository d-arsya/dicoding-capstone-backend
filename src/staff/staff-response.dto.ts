import { ApiProperty } from '@nestjs/swagger';
import { AuthUserDto } from '../auth/auth-response.dto.js';
import { ApiMetaDto } from '../common/api-response.dto.js';

export class StaffResponseDto extends AuthUserDto {}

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
