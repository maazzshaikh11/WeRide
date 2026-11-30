# WeRide realtime location gateway (Go, native WebSocket).
# Build:  docker build -t weride-gateway ./server
# Run:    docker run -p 8080:8080 -e FIREBASE_PROJECT_ID=<project> weride-gateway
#
# Auth: the gateway verifies Firebase ID tokens and checks ride membership, so it
# needs FIREBASE_PROJECT_ID. On Cloud Run, use the service account attached to the
# service (no key file) — never bake credentials into the image.
FROM golang:1.27-alpine AS build

WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
# Static binary: the runtime image has no libc.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/weride-gateway .

FROM alpine:3.20
# CA certs: the gateway calls Google's JWKS and Firestore over HTTPS.
RUN apk add --no-cache ca-certificates \
 && adduser -D -u 10001 weride
COPY --from=build /out/weride-gateway /usr/local/bin/weride-gateway
USER weride
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/weride-gateway"]
CMD ["-addr", ":8080"]
