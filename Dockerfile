# syntax=docker/dockerfile:1.7
# Build the static site, then serve it from an unprivileged, read-only nginx.
# Production runs on Cloudflare; this image is for local prod-like runs and portability.

FROM node:24-alpine AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build && node scripts/nginx-headers.mjs > /app/headers.conf

# Official image (gets nginx security releases sooner than nginx-unprivileged), run as the nginx user.
# Pid and temp files move to /tmp so it works unprivileged on a read-only filesystem.
FROM nginx:stable-alpine
RUN apk upgrade --no-cache  && sed -i -e '/^user /d' -e 's#^pid .*#pid /tmp/nginx.pid;#'       -e 's#^http {#http {
    client_body_temp_path /tmp/client_temp;
    proxy_temp_path /tmp/proxy_temp;
    fastcgi_temp_path /tmp/fastcgi_temp;
    uwsgi_temp_path /tmp/uwsgi_temp;
    scgi_temp_path /tmp/scgi_temp;#' /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/headers.conf /etc/nginx/snippets/headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
