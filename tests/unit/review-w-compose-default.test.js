import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const readYaml = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// External compatibility contract, not a snapshot of our own file.
//
// Source: the official `postgres` image entrypoint passes POSTGRES_INITDB_ARGS
// straight into `initdb`. PostgreSQL 18's initdb documents these long options
// and aborts on anything else.
const INITDB_LONG_OPTIONS = new Set([
  "--allow-group-access",
  "--auth",
  "--auth-host",
  "--auth-local",
  "--builtin-locale",
  "--data-checksums",
  "--debug",
  "--discard-caches",
  "--encoding",
  "--help",
  "--icu-locale",
  "--icu-rules",
  "--locale",
  "--locale-provider",
  "--lc-collate",
  "--lc-ctype",
  "--lc-messages",
  "--lc-monetary",
  "--lc-numeric",
  "--lc-time",
  "--no-clean",
  "--no-data-checksums",
  "--no-instructions",
  "--no-locale",
  "--no-sync",
  "--no-sync-data-files",
  "--pgdata",
  "--pwprompt",
  "--pwfile",
  "--set",
  "--show",
  "--sync-only",
  "--sync-method",
  "--text-search-config",
  "--username",
  "--version",
  "--waldir",
  "--wal-segsize",
]);

// Source: the official image for PostgreSQL 18+ sets
// PGDATA=/var/lib/postgresql/<major>/docker and declares its volume at
// /var/lib/postgresql. The entrypoint refuses to boot when
// /var/lib/postgresql/data is a mount point, so 18+ needs the parent mount.
const PG18_VOLUME_TARGET = "/var/lib/postgresql";
const LEGACY_VOLUME_TARGET = "/var/lib/postgresql/data";

const serverSettings = (service) => {
  const settings = {};
  const command = service.command ?? [];
  for (let index = 0; index < command.length; index += 1) {
    if (command[index] !== "-c") continue;
    const [key, value] = String(command[index + 1] ?? "").split("=");
    settings[key] = value;
  }
  return settings;
};

const mountTarget = (volume) => String(volume).split(":").pop();

const initdbLongOptions = (service) => {
  const args = String(service.environment?.POSTGRES_INITDB_ARGS ?? "").split(/\s+/).filter(Boolean);
  return args.filter((arg) => arg.startsWith("--"));
};

describe("default Compose file does not require PostgreSQL configuration", () => {
  it("keeps required Postgres password interpolation in the opt-in override", () => {
    const defaultComposeSource = readYaml("docker-compose.yml");
    const postgresComposeSource = readYaml("docker-compose.postgres.yml");
    const defaultCompose = parse(defaultComposeSource);
    const postgresCompose = parse(postgresComposeSource);

    expect(defaultComposeSource).not.toMatch(/\$\{[^}]+:\?/);
    expect(Object.keys(defaultCompose.services)).toEqual(["durindoor"]);
    expect(postgresCompose.services).toEqual(expect.objectContaining({
      postgres16: expect.any(Object),
      postgres17: expect.any(Object),
      postgres18: expect.any(Object),
    }));
    for (const service of Object.values(postgresCompose.services)) {
      expect(service.environment.POSTGRES_PASSWORD).toBe("${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env}");
    }
    expect(postgresCompose.volumes).toEqual({
      "durindoor-pg16-data": { name: "durindoor-pg16-data" },
      "durindoor-pg17-data": { name: "durindoor-pg17-data" },
      "durindoor-pg18-data": { name: "durindoor-pg18-data" },
    });
  });
});

describe("optional PostgreSQL Compose profiles match the upstream image contract", () => {
  const postgresCompose = () => parse(readYaml("docker-compose.postgres.yml"));
  const postgresComposeSource = () => readYaml("docker-compose.postgres.yml");

  it("passes only initdb-supported long options to the PG18 image", () => {
    const source = postgresComposeSource();
    const compose = postgresCompose();

    for (const service of Object.values(compose.services)) {
      const options = initdbLongOptions(service);
      for (const option of options) {
        expect(INITDB_LONG_OPTIONS.has(option)).toBe(true);
      }
      // io_method and io_workers are server settings, never initdb options.
      expect(options.filter((option) => option.startsWith("--io"))).toEqual([]);
    }

    // `io_max_workers` is not a PostgreSQL 18 setting.
    expect(source).not.toMatch(/io[-_]max[-_]workers/);
  });

  it("carries the PG18 async I/O settings as server command-line options", () => {
    const compose = postgresCompose();
    const settings = serverSettings(compose.services.postgres18);

    expect(settings.io_method).toBe("worker");
    expect(settings.io_workers).toBe("8");
  });

  it("mounts the PG18 volume at the image's data parent and keeps 16/17 paths", () => {
    const compose = postgresCompose();

    const pg18Mounts = compose.services.postgres18.volumes.map(mountTarget);
    expect(pg18Mounts).toEqual([PG18_VOLUME_TARGET]);
    expect(pg18Mounts).not.toContain(LEGACY_VOLUME_TARGET);

    for (const service of ["postgres16", "postgres17"]) {
      expect(compose.services[service].volumes.map(mountTarget)).toEqual([LEGACY_VOLUME_TARGET]);
    }
  });

  it("keeps the PG16 and PG17 server defaults free of PG18-only settings", () => {
    const compose = postgresCompose();

    for (const service of ["postgres16", "postgres17"]) {
      const settings = serverSettings(compose.services[service]);
      expect(settings.io_method).toBeUndefined();
      expect(settings.io_workers).toBeUndefined();
    }
    expect(serverSettings(compose.services.postgres17)).toMatchObject({
      wal_level: "replica",
      log_lock_waits: "on",
    });
    expect(serverSettings(compose.services.postgres16)).toEqual({});
  });

  it("keeps the profiles opt-in and the clusters off the host network", () => {
    const compose = postgresCompose();
    const defaultCompose = parse(readYaml("docker-compose.yml"));

    for (const [name, service] of Object.entries(compose.services)) {
      expect(service.profiles).toEqual([name]);
      expect(service.ports).toBeUndefined();
      expect(service.healthcheck.test).toEqual(["CMD-SHELL", "pg_isready -U durindoor"]);
    }

    expect(Object.keys(defaultCompose.services)).toEqual(["durindoor"]);
    expect(defaultCompose.services.durindoor.profiles).toBeUndefined();
  });
});
