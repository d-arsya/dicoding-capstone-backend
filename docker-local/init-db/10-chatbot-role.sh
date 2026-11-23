#!/bin/sh
# Role dan skema `chatbot` untuk layanan AI (dicoding-capstone-ai/deploy/postgres-role.sql).
# Hanya berjalan saat volume database masih kosong.
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -v password="'$CHATBOT_DB_PASSWORD'" -f /deploy/postgres-role.sql
