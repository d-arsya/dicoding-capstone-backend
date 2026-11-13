import { ApiProperty } from '@nestjs/swagger';
import { UserRole, UserStatus } from './auth.types.js';

export class AuthUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  tenantId!: string;

  @ApiProperty({ example: 'owner@banyubening.com' })
  email!: string;

  @ApiProperty({ example: 'Banyu Bening Owner' })
  displayName!: string;

  @ApiProperty({ enum: UserRole, example: UserRole.OWNER })
  role!: UserRole;

  @ApiProperty({ enum: UserStatus, example: UserStatus.ACTIVE })
  status!: UserStatus;

  @ApiProperty({ example: false })
  mustChangePassword!: boolean;
}

export class AuthSessionDto {
  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

export class CsrfTokenDto {
  @ApiProperty()
  csrfToken!: string;
}

export class AuthDataDto {
  @ApiProperty({ type: AuthUserDto })
  user!: AuthUserDto;

  @ApiProperty({ type: AuthSessionDto, required: false })
  session?: AuthSessionDto;
}

export class AuthActionResponseDto {
  @ApiProperty({ example: true })
  revoked!: boolean;
}
