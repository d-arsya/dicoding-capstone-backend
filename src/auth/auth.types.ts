export enum UserRole {
  OWNER = 'owner',
  ADMIN = 'admin',
  CASHIER = 'cashier',
}

export enum UserStatus {
  ACTIVE = 'active',
  DISABLED = 'disabled',
}

export interface AuthenticatedUser {
  id: string;
  tenantId: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  sessionId: string;
  mustChangePassword: boolean;
}

export interface AccessTokenPayload {
  sub: string;
  tid: string;
  sid: string;
  role: UserRole;
  jti: string;
  typ: 'access';
  iat?: number;
  exp?: number;
}

export interface RefreshTokenPayload {
  sub: string;
  tid: string;
  sid: string;
  role: UserRole;
  jti: string;
  typ: 'refresh';
  iat?: number;
  exp?: number;
}
