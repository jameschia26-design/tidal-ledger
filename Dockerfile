# One image: Go server + built frontend. Listens on $PORT (default 8080). No compose needed.
# Configuration is environment only (SAGE_DATABASE_URL, SAGE_ORIGIN, SAGE_CSRF_KEY, ...); see server/README.md.
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN npm run build

FROM golang:1.26-alpine AS api
WORKDIR /src
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/sage ./cmd/server

FROM alpine:3
RUN apk add --no-cache ca-certificates && adduser -D -H -u 10001 sage
WORKDIR /app
COPY --from=api /out/sage /app/sage
COPY --from=web /app/dist /app/dist
ENV PORT=8080 SAGE_STATIC_DIR=/app/dist
USER 10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
ENTRYPOINT ["/app/sage"]
CMD ["serve"]
