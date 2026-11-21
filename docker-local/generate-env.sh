#!/bin/sh
# Membuat docker-local/.env: pasangan kunci ES256 sesi chat, token layanan chatbot, dan
# kata sandi role database chatbot. Khusus lokal; tidak menimpa .env yang sudah ada.
set -e
cd "$(dirname "$0")"
if [ -f .env ]; then
  echo ".env sudah ada; hapus dulu bila ingin membuat kunci baru."
  exit 0
fi

workdir=$(mktemp -d)
trap 'rm -rf "$workdir"' EXIT
openssl ecparam -name prime256v1 -genkey -noout 2>/dev/null |
  openssl pkcs8 -topk8 -nocrypt -out "$workdir/private.pem"
openssl ec -in "$workdir/private.pem" -pubout -out "$workdir/public.pem" 2>/dev/null

# PEM ditulis satu baris dengan `\n` literal; backend dan layanan AI sama-sama menerimanya.
pem_line() { awk 'NR > 1 { printf "%s", "\\" "n" } { printf "%s", $0 }' "$1"; }

umask 077
{
  echo '# Dibuat oleh generate-env.sh untuk pengembangan lokal. Jangan dipakai di produksi.'
  # printf, bukan echo: echo di /bin/sh macOS menerjemahkan `\n` menjadi baris baru.
  printf "CHAT_SESSION_PRIVATE_KEY='%s'\n" "$(pem_line "$workdir/private.pem")"
  printf "CHAT_SESSION_PUBLIC_KEY='%s'\n" "$(pem_line "$workdir/public.pem")"
  echo "CHATBOT_SERVICE_TOKEN=$(openssl rand -hex 32)"
  echo "CHATBOT_DB_PASSWORD=$(openssl rand -hex 16)"
} > .env
echo ".env dibuat."
