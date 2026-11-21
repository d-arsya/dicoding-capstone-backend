import type { Request } from 'express';
import type { RestaurantConfigEntity } from '../restaurant/entities/restaurant-config.entity.js';
import type { RestaurantTableEntity } from '../tables/entities/restaurant-table.entity.js';

export const CHAT_SESSION_ISSUER = 'tumbass-api';
export const CHAT_SESSION_AUDIENCE = 'tumbass-chatbot';

/** Klaim JWT sesi chat. Payload dapat dibaca klien, jadi hanya berisi id. */
export interface ChatSessionClaims {
  sub: string;
  tid: string;
  tbl: string;
  qtv: string;
  iat: number;
  exp: number;
}

/** Sesi chat yang sudah diverifikasi dan masih berlaku terhadap data terkini. */
export interface ChatSession {
  sessionId: string;
  tenant: RestaurantConfigEntity;
  table: RestaurantTableEntity;
}

export interface ChatbotRequest extends Request {
  chatSession?: ChatSession;
}
