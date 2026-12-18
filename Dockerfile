FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build
WORKDIR /src
COPY src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj src/SanayiOtoServis.Api/
RUN dotnet restore src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj
COPY src/SanayiOtoServis.Api/ src/SanayiOtoServis.Api/
RUN dotnet publish src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS api
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
# Run the API as the unprivileged "app" user bundled with the .NET images.
# The /data mounts stay writable; the rest of the root filesystem is read-only
# in docker-compose.yml.
COPY --chown=app:app --from=api-build /out .
RUN mkdir -p /data/documents /data/keys && chown -R app:app /data
USER app
EXPOSE 8080
ENTRYPOINT ["dotnet", "SanayiOtoServis.Api.dll"]

FROM node:24-alpine AS web-build
WORKDIR /web
ARG VITE_SHOW_PLATFORM_LOGIN=
ENV VITE_SHOW_PLATFORM_LOGIN=$VITE_SHOW_PLATFORM_LOGIN
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# The unprivileged image already runs as the "nginx" user and listens on 8080;
# no root master process or NET_BIND_SERVICE capability is needed.
FROM nginxinc/nginx-unprivileged:stable-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=web-build /web/dist /usr/share/nginx/html
EXPOSE 8080
