# Standar Arsitektur: Environment Configuration & Cookie Directives

Dokumen ini menjelaskan standar pengelolaan konfigurasi environment (`ConfigService`) dan penanganan cookies di layer Service dan Controller pada backend Banyu Bening.

---

## 1. Prinsip Utama

1. **Thin Controller:** Controller bertindak murni sebagai transporter HTTP (menerima DTO, memanggil service, meneruskan direktif response). Controller **dilarang** menginjeksi `ConfigService` secara langsung untuk mengelola konfigurasi infrastruktur (seperti TTL token, cookie flags `secure`/`sameSite`, atau rahasia JWT/CSRF).
2. **Strongly-Typed Config di Service:** Seluruh pembacaan konfigurasi environment pada application service dan client wajib menggunakan `ConfigService<AppEnv, true>` yang divalidasi oleh skema Zod di [`src/config/env.schema.ts`](../src/config/env.schema.ts).
3. **Eager Extraction di Constructor:** Service mengekstrak seluruh nilai environment yang dibutuhkannya pada saat instansiasi (di dalam constructor), bukan via lookup berulang di dalam method atau via manual casting `getOrThrow<T>`.
4. **Cookie Directives Pattern:** Service yang menghasilkan atau menghapus sesi mengembalikan instruksi cookie siap pakai (`CookieDirective[]` atau `ClearCookieDirective[]`). Controller cukup mengeksekusi direktif tersebut menggunakan helper murni di Express `Response`.

---

## 2. Alur Kerja (Workflow)

```mermaid
sequenceDiagram
    autonumber
    actor Client as Frontend / Browser
    participant Ctrl as AuthController
    participant Svc as AuthService
    participant Helper as auth-cookies (Pure Helper)
    participant Config as ConfigService&lt;AppEnv, true&gt;

    Note over Svc,Config: Eager extraction saat bootstrapping modul
    Svc->>Config: config.get('COOKIE_SECURE'), config.get('JWT_ACCESS_SECRET'), dll.

    Client->>Ctrl: POST /api/v1/auth/login
    Ctrl->>Svc: login(tenantId, input, requestId)
    Svc->>Svc: Validasi kredensial & sign JWT
    Svc->>Svc: createAuthCookies(accessToken, refreshToken)
    Svc-->>Ctrl: Return { user, expiresAt, cookies: CookieDirective[] }
    
    Ctrl->>Helper: applyAuthCookies(response, result.cookies)
    Helper->>Client: response.cookie('access_token', ...), response.cookie('refresh_token', ...)
    Ctrl-->>Client: Return JSON Envelope { user, session }
```

---

## 3. Spesifikasi Tipe & Helper

Helper di [`src/auth/auth-cookies.ts`](../src/auth/auth-cookies.ts) beroperasi sebagai fungsi murni tanpa dependensi ke container NestJS:

```typescript
import type { CookieOptions, Response } from 'express';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export interface CookieDirective {
  name: string;
  value: string;
  options: CookieOptions;
}

export interface ClearCookieDirective {
  name: string;
  options: CookieOptions;
}

export function applyAuthCookies(
  response: Response,
  cookies: readonly CookieDirective[],
): void {
  for (const cookie of cookies) {
    response.cookie(cookie.name, cookie.value, cookie.options);
  }
}

export function applyClearCookies(
  response: Response,
  cookies: readonly ClearCookieDirective[],
): void {
  for (const cookie of cookies) {
    response.clearCookie(cookie.name, cookie.options);
  }
}
```

---

## 4. Pola Implementasi Service (Eager Extraction)

Pada [`src/auth/auth.service.ts`](../src/auth/auth.service.ts):

```typescript
@Injectable()
export class AuthService {
  private readonly accessSecret: string;
  private readonly refreshSecret: string;
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;
  private readonly cookieSecure: boolean;
  private readonly cookieSameSite: 'lax' | 'strict' | 'none';

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(AuthSessionEntity)
    private readonly sessions: Repository<AuthSessionEntity>,
    private readonly jwt: JwtService,
    config: ConfigService<AppEnv, true>, // Strongly-typed via AppEnv
  ) {
    // Eager extraction: fail-fast, 100% type-safe tanpa manual casting
    this.accessSecret = config.get('JWT_ACCESS_SECRET');
    this.refreshSecret = config.get('JWT_REFRESH_SECRET');
    this.accessTtlSeconds = config.get('JWT_ACCESS_TTL_SECONDS');
    this.refreshTtlSeconds = config.get('JWT_REFRESH_TTL_SECONDS');
    this.cookieSecure = config.get('COOKIE_SECURE');
    this.cookieSameSite = config.get('COOKIE_SAME_SITE');
  }

  async login(...): Promise<TokenBundle> {
    // ...
    return {
      accessToken,
      refreshToken,
      user: this.toAuthenticatedUser(candidate, sessionId),
      expiresAt,
      cookies: this.createAuthCookies(accessToken, refreshToken),
    };
  }

  async logout(...): Promise<ClearCookieResult> {
    // ...
    return { clearCookies: this.createClearCookies() };
  }
}
```

---

## 5. Pola Implementasi Controller (Decoupled & Clean)

Pada [`src/auth/auth.controller.ts`](../src/auth/auth.controller.ts):

```typescript
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly csrfService: CsrfService,
    // TIDAK ADA INJEKSI ConfigService DI SINI!
  ) {}

  @Post('login')
  async login(
    @Req() request: AuthenticatedRequest,
    @Body({ schema: loginSchema }) input: LoginInput,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(
      this.tenantId(request),
      input,
      requestContext.getStore()?.requestId ?? null,
    );
    // Terapkan direktif cookie tanpa perlu tahu konfigurasi environment di baliknya
    applyAuthCookies(response, result.cookies);
    return {
      user: this.toPublicUser(result.user),
      session: { expiresAt: result.expiresAt.toISOString() },
    };
  }

  @Post('logout')
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.logout(
      request.user?.tenantId ?? this.tenantId(request),
      request.user?.sessionId,
      requestContext.getStore()?.requestId ?? null,
    );
    applyClearCookies(response, result.clearCookies);
    return { revoked: true };
  }
}
```

---

## 6. Anti-Pattern yang Dilarang

| Anti-Pattern | Mengapa Dilarang | Alternatif yang Benar |
| :--- | :--- | :--- |
| **Injeksi `ConfigService` di Controller** | Mengotori controller dengan konfigurasi infrastruktur, merusak prinsip *Thin Controller*, dan mempersulit unit testing controller. | Gunakan Cookie Directives pattern dari Service, lalu terapkan dengan helper murni. |
| **Untyped `config.getOrThrow<string>('KEY')`** | Rentan salah ketik nama key (`KEY`), compiler TypeScript tidak memvalidasi keberadaan key pada skema Zod. | Gunakan `ConfigService<AppEnv, true>` dan method `.get('KEY')` yang sudah otomatis terinferensi. |
| **Module-level `process.env` di Service** | Mem-bypass validasi Zod saat startup dan sulit diuji/di-mock pada unit testing. | Injeksi `ConfigService<AppEnv, true>` via Dependency Injection NestJS. *(Pengecualian hanya untuk script standalone di luar NestJS seperti TypeORM migration CLI).* |
