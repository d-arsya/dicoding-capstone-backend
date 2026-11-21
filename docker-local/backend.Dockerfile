# Image backend untuk pengembangan lokal. Berbeda dari Dockerfile repo: dependensi dev
# (mis. pino-pretty untuk log NODE_ENV=development) tidak di-prune.
FROM node:24-alpine

WORKDIR /app
RUN npm install -g pnpm@12.16.1

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src/ ./src/
RUN pnpm run build

EXPOSE 4050
CMD ["sh", "-c", "pnpm db:migrate && node dist/main.js"]
