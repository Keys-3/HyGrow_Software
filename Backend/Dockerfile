FROM node:22-bookworm-slim
ENV NODE_ENV=production
ENV HYGROW_BEHIND_COOLIFY_PROXY=true
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --chown=node:node . .
USER node
EXPOSE 3000
CMD ["node", "server.js"]
