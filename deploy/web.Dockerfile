FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY FrontEnd/package*.json ./
RUN npm ci
COPY FrontEnd/ ./
ENV EXPO_NO_TELEMETRY=1
ARG EXPO_PUBLIC_BACKEND_URL=https://hygrow.onrender.com
ARG EXPO_PUBLIC_CONTACT_BACKEND_URL
ARG EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
ARG EXPO_PUBLIC_DEVICE_ID
ARG EXPO_PUBLIC_RAZORPAY_KEY_ID
RUN npm run build:web

FROM nginx:alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
