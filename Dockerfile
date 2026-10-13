# GardenOfMORR: one image, one Render web service (spine runtime diagram). Build: `docker build .`
# Nothing here migrates the database (AD-15); the CI deploy job does that before Render builds this.

# 1. SPA. `npm run build` includes the token lint, so a stray colour literal fails the image.
FROM node:24.21.0-bookworm-slim AS web
WORKDIR /src/src/WFRP.Web
COPY src/WFRP.Web/package.json src/WFRP.Web/package-lock.json ./
RUN npm ci
COPY src/WFRP.Web/ ./
RUN npm run build

# 2. rules.sqlite from the committed seed, then the API. build.py shells out to `dotnet run` MarginBake,
#    whose calibration gate fails this stage on a regression (AD-8): no artifact, no image.
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
COPY --from=ghcr.io/astral-sh/uv:0.9.14 /uv /usr/local/bin/uv
ENV UV_PYTHON_INSTALL_DIR=/opt/uv-python DOTNET_CLI_TELEMETRY_OPTOUT=1
WORKDIR /src
COPY global.json WFRP.sln pyproject.toml uv.lock ./
COPY src/WFRP.Rules/ src/WFRP.Rules/
COPY src/WFRP.Api/ src/WFRP.Api/
COPY tools/ tools/
COPY data/ data/
RUN uv run --with jsonschema --with referencing tools/build-rulesdb/build.py --out /out/rules.sqlite
# The package ships the Playwright driver as 0744; the app runs as $APP_UID and must be able to exec it.
# chmod here, not in the runtime stage, where it would copy the 120 MB binary into a second layer.
RUN dotnet publish src/WFRP.Api -c Release -r linux-x64 --self-contained false -o /app \
    && chmod 0755 /app/.playwright/node/linux-x64/node

# 3. Runtime. Chromium (headless shell only; PdfRenderer launches headless) and its OS libraries are
#    installed here, at build time, with the Playwright driver the publish output ships, so the browser
#    revision always matches the Microsoft.Playwright package. Never installed at container start.
FROM mcr.microsoft.com/dotnet/aspnet:10.0
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    ASPNETCORE_HTTP_PORTS=8080
WORKDIR /app
COPY --from=api /app ./
RUN .playwright/node/linux-x64/node .playwright/package/cli.js install --with-deps --only-shell chromium \
    && rm -rf /var/lib/apt/lists/*
# build.py writes via mkstemp (mode 0600, root); the app runs as $APP_UID and opens it read-only.
COPY --from=api --chmod=0444 /out/rules.sqlite ./rules.sqlite
COPY --from=web /src/src/WFRP.Web/dist ./wwwroot
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "WFRP.Api.dll"]
