# Provisioning may use network; the resulting QA runtime has no external network.
FROM node:24.22.2-bookworm-slim AS deps
WORKDIR /usr/src/app
RUN apt-get update \
 && apt-get install --no-install-recommends -y python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Required build-context input: pnpm-workspace.yaml declares `patchedDependencies`
# (glob@14.0.6 -> patches/glob@14.0.6.patch). A frozen install resolves and applies
# those patch files from the workspace root, so the patch inputs must already exist in
# the image BEFORE the install runs; without them pnpm aborts with
# ERR_PNPM_PATCH_NOT_FOUND and the deps stage never produces a usable image.
# Copy the whole `patches/` directory rather than a single file so that every declared
# patch input is present, and keep the bytes identical to the repository copies so the
# patch hash frozen into pnpm-lock.yaml still matches.
# Regression: tests/unit/e2e-docker-patch-inputs.test.js
COPY patches/ ./patches/
RUN corepack enable
RUN --mount=type=cache,target=/root/.pnpm-store pnpm install --frozen-lockfile --store-dir=/root/.pnpm-store

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=6144
COPY . .
RUN pnpm run build
RUN pnpm run storybook:build

FROM deps AS browsers
ENV PLAYWRIGHT_BROWSERS_PATH=/usr/src/app/.ms-playwright
ARG PLAYWRIGHT_DOWNLOAD_HOST
RUN PLAYWRIGHT_DOWNLOAD_HOST=${PLAYWRIGHT_DOWNLOAD_HOST} node node_modules/playwright/cli.js install --with-deps chromium firefox webkit

FROM browsers AS runtime
WORKDIR /usr/src/app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    DURIN_QA_HARDENED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/usr/src/app/.ms-playwright \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    HOSTNAME=127.0.0.1
COPY --from=build --chown=node:node /usr/src/app/.next/standalone ./.next/standalone
COPY --from=build --chown=node:node /usr/src/app/.next/static ./.next/standalone/.next/static
COPY --from=build --chown=node:node /usr/src/app/public ./.next/standalone/public
COPY --from=build --chown=node:node /usr/src/app/storybook-static ./storybook-static
COPY --from=build --chown=node:node /usr/src/app/src ./src
COPY --from=build --chown=node:node /usr/src/app/open-sse ./open-sse
COPY --from=build --chown=node:node /usr/src/app/scripts ./scripts
COPY --from=build --chown=node:node /usr/src/app/tests ./tests
COPY --from=build --chown=node:node /usr/src/app/.storybook ./.storybook
COPY --from=build --chown=node:node /usr/src/app/playwright.config.mjs ./playwright.config.mjs
RUN mkdir -p /usr/src/app/qa/runs && chown -R node:node /usr/src/app/qa
USER node
ENTRYPOINT ["node"]
CMD ["tests/e2e/qa-child-entry.mjs", "test", "--target", "app"]
