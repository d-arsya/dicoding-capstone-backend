import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service.js';
import { CsrfService } from './csrf.service.js';
import { AuthGuard, RolesGuard, SessionGuard } from './auth.guards.js';
import { AuthSessionEntity } from './entities/auth-session.entity.js';
import { AuditLogEntity } from './entities/audit-log.entity.js';
import { UserEntity } from './entities/user.entity.js';
import { AuthController } from './auth.controller.js';
import { CsrfGuard } from './csrf.guard.js';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([UserEntity, AuthSessionEntity, AuditLogEntity]),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    CsrfService,
    CsrfGuard,
    AuthGuard,
    SessionGuard,
    RolesGuard,
  ],
  exports: [
    AuthService,
    CsrfService,
    CsrfGuard,
    AuthGuard,
    SessionGuard,
    RolesGuard,
  ],
})
export class AuthModule {}
