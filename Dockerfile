FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api-build
WORKDIR /src
COPY src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj src/SanayiOtoServis.Api/
RUN dotnet restore src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj
COPY src/SanayiOtoServis.Api/ src/SanayiOtoServis.Api/
RUN dotnet publish src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj -c Release --no-restore -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS api
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
COPY --from=api-build /out .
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

FROM nginx:stable-alpine AS web
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/security-headers.conf
COPY --from=web-build /web/dist /usr/share/nginx/html
EXPOSE 80
