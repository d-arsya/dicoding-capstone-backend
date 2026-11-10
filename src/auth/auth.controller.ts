import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { requestContext } from '../observability/request-context.js';
import { AuthService } from './auth.service.js';
import { AuthGuard, SessionGuard } from './auth.guards.js';
import {
  clearAuthCookies,
  setAuthCookies,
  REFRESH_COOKIE,
} from './auth-cookies.js';
import { CsrfService } from './csrf.service.js';
import { loginSchema, type LoginInput } from './auth.schemas.js';
import type { AuthenticatedRequest } from './request.types.js';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly csrfService: CsrfService,
    private readonly config: ConfigService,
  ) {}

  @Get('csrf')
  @ApiOperation({ summary: 'Generate a CSRF token' })
  getCsrf(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return { csrfToken: this.csrfService.generateToken(request, response) };
  }

  @Post('login')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        password: { type: 'string', format: 'password' },
      },
      required: ['email', 'password'],
    },
  })
  async login(
    @Body({ schema: loginSchema }) input: LoginInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(
      input,
      requestContext.getStore()?.requestId ?? null,
    );
    setAuthCookies(
      response,
      this.config,
      result.accessToken,
      result.refreshToken,
    );
    return {
      user: this.toPublicUser(result.user),
      session: { expiresAt: result.expiresAt.toISOString() },
    };
  }

  @Post('refresh')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rotate the refresh token' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.refresh(
      request.cookies?.[REFRESH_COOKIE],
      requestContext.getStore()?.requestId ?? null,
    );
    setAuthCookies(
      response,
      this.config,
      result.accessToken,
      result.refreshToken,
    );
    return {
      user: this.toPublicUser(result.user),
      session: { expiresAt: result.expiresAt.toISOString() },
    };
  }

  @Post('logout')
  @UseGuards(AuthGuard, SessionGuard)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Revoke the current session' })
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.logout(
      request.user?.sessionId,
      requestContext.getStore()?.requestId ?? null,
    );
    clearAuthCookies(response, this.config);
    return { revoked: true };
  }

  @Get('me')
  @UseGuards(AuthGuard, SessionGuard)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Get the current user' })
  me(@Req() request: AuthenticatedRequest) {
    return { user: this.toPublicUser(request.user) };
  }

  private toPublicUser(user: AuthenticatedRequest['user']) {
    if (!user) throw new Error('Authenticated user is missing');
    const { sessionId: _sessionId, ...publicUser } = user;
    return publicUser;
  }
}
