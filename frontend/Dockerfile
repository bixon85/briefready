FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# The browser uses relative /api/* on its own origin; the Next.js route handler
# app/api/[...path]/route.ts proxies to the server-only BACKEND_URL at runtime.
# No backend hostname or secret belongs in NEXT_PUBLIC_* values.
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
# Set BACKEND_URL at runtime to the backend origin (e.g. http://backend:8000).
ENV BACKEND_URL=http://127.0.0.1:8000
EXPOSE 3000
CMD ["npm", "start"]
