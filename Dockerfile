# FlowBot on Cloud Run — one container serving the marketing pages, the React
# bot builder (/app), the REST API and every provider webhook, exactly as the
# app does locally. Unlike the Vercel function this is a persistent process, so
# server.js takes its app.listen() path and the broadcast worker runs in-process.

# ---------- build the frontend ----------
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --include=dev
COPY frontend/ ./
# Vite inlines VITE_* at build time, so the client id has to be present here.
ARG VITE_GOOGLE_CLIENT_ID=""
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npm run build && npm run build:sidekick

# ---------- backend dependencies ----------
FROM node:22-slim AS backend-deps
WORKDIR /app/backend
# @napi-rs/canvas and pdfjs-dist ship prebuilt binaries; no toolchain needed.
COPY backend/package.json backend/package-lock.json* ./
# backend/package-lock.json is out of sync with package.json (the repo's own build
# script uses npm install for the same reason), so npm ci cannot be used here.
RUN npm install --omit=dev

# ---------- runtime ----------
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=backend-deps /app/backend/node_modules ./backend/node_modules
COPY backend/ ./backend/
COPY --from=frontend /app/frontend/dist ./frontend/dist
# Cloud Run sends requests to $PORT; server.js already honours it.
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "backend/server.js"]
