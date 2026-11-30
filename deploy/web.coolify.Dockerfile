FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY Frontend/package*.json ./
RUN npm ci
COPY Frontend/ ./
ENV EXPO_NO_TELEMETRY=1
ARG EXPO_PUBLIC_BACKEND_URL
ARG EXPO_PUBLIC_HYGROW_DATA_BACKEND=postgres
RUN node -e 'const origin = process.env.EXPO_PUBLIC_BACKEND_URL; const url = new URL(origin); if (url.protocol !== "https:" || url.origin !== origin || url.hostname === "hygrow.onrender.com") throw new Error("Set HYGROW_PUBLIC_ORIGIN to the HTTPS origin of the Coolify web service, without a trailing slash.")' \
    && npm run build:web

FROM nginx:1.28-alpine
COPY deploy/nginx.coolify.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
