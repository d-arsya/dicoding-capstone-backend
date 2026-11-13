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
