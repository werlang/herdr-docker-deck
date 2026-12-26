import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ENGINE_PROBE_MS,
  needsEngineProbe,
  validateDockerIdentifier,
  classifyDockerFile,
  isSecretEnvKey,
  parseContainerLabels,
  isPathInside,
  resolveDockerContext,
  buildFileEditorTabProps,
  buildComposeArgs,
  buildComposeUpArgs,
  buildComposeDownArgs,
  buildComposeStartArgs,
  buildComposeStopArgs,
  buildComposeRestartArgs,
  buildComposePullArgs,
  buildComposeBuildArgs,
  buildComposeRebuildArgs,
  buildComposeRecreateArgs,
  buildComposeRmArgs,
  buildComposeLogsArgs,
  buildContainerLogsArgs,
  buildContainerShellArgs,
  buildContainerActionArgs,
  buildContainerActionArgsForMany,
  buildContainerRmArgs,
  isMissingComposeFileError,
  stripComposeFileArgs,
  findRemainingContainerIds,
  buildVolumeInspectArgs,
  buildVolumeBrowseArgs,
  buildVolumeBackupArgs,
  buildVolumeRestoreArgs,
  buildVolumeCloneArgs,
  buildVolumePruneArgs,
  buildImageHistoryArgs,
  buildImagePruneArgs,
  buildImageRmArgs,
  buildNetworkInspectArgs,
  buildNetworkPruneArgs,
  buildNetworkRmArgs,
  buildSystemDfArgs,
  buildBuilderPruneArgs,
  normalizeContainerInspect,
  buildContainerTree,
  getProjectMenuItems,
  getServiceMenuItems,
  getContainerMenuItems,
  buildConfirmationSpec,
  findExistingActionTerminal,
  rightGroupHasFocus,
  clampMenuPosition,
  resolveDockerMenuPosition,
  groupDiscoveredComposeFiles,
  parseComposeFileFromEnv,
  parseComposeConfigJson,
  composeProjectNameFromFolder,
  parseComposeLsStatus,
  buildHiddenTerminalArgs,
  parseHcTerminalAddress,
  parseHcWaitResult,
  stripAnsiCodes,
  isLightColor,
  parseDockerfileExpose,
  getDockerfileMenuItems,
  buildDockerfileBuildArgs,
  buildDockerfileRunArgs,
  resolveServiceContainerId,
  matchDockerRequestTarget,
  parseDockerSizeBytes,
  isAnonymousVolume,
  buildImageTree,
  getImageMenuItems,
  buildVolumeTree,
  getVolumeMenuItems,
  buildNetworkTree,
  getNetworkMenuItems,
  parseSystemDf,
  parseSystemDfVerbose,
  buildGranularPrunePlan,
  normalizeImageInspect,
  normalizeVolumeInspect,
  normalizeNetworkInspect,
} from "../mods/docker-manager/docker-logic.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, "fixtures");

// Load fixtures
const containersRaw = fs
  .readFileSync(path.join(fixturesDir, "containers.ndjson"), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line));

const composeLs = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, "compose-ls.json"), "utf8")
);

const inspectContainer = JSON.parse(
  fs.readFileSync(path.join(fixturesDir, "inspect-container.json"), "utf8")
);

const imagesRaw = fs
  .readFileSync(path.join(fixturesDir, "images.ndjson"), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line));

const volumesRaw = fs
  .readFileSync(path.join(fixturesDir, "volumes.ndjson"), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line));

const networksRaw = fs
  .readFileSync(path.join(fixturesDir, "networks.ndjson"), "utf8")
  .trim()
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => JSON.parse(line));

const systemDfRaw = fs.readFileSync(path.join(fixturesDir, "system-df.ndjson"), "utf8");
const systemDfVRaw = fs.readFileSync(path.join(fixturesDir, "system-df-v.json"), "utf8");
const infoRaw = JSON.parse(fs.readFileSync(path.join(fixturesDir, "info.json"), "utf8"));

// ============================================================================
// 1. Labels and Identity
// ============================================================================

test("parseContainerLabels: returns empty object for falsy or empty inputs", () => {
  assert.deepEqual(parseContainerLabels(""), {});
  assert.deepEqual(parseContainerLabels(null), {});
  assert.deepEqual(parseContainerLabels(undefined), {});
  assert.deepEqual(parseContainerLabels("   "), {});
});

test("parseContainerLabels: parses standard key-value pairs", () => {
  const result = parseContainerLabels("com.example.vendor=ACME,version=1.0.0");
  assert.equal(result["com.example.vendor"], "ACME");
  assert.equal(result["version"], "1.0.0");
});

test("parseContainerLabels: preserves commas inside config_files", () => {
  const raw =
    "com.docker.compose.project.config_files=/home/app/compose.yaml,/home/app/compose.override.yaml,com.docker.compose.project=webapp";
  const parsed = parseContainerLabels(raw);
  assert.equal(
    parsed["com.docker.compose.project.config_files"],
    "/home/app/compose.yaml,/home/app/compose.override.yaml"
  );
  assert.equal(parsed["com.docker.compose.project"], "webapp");
});

test("parseContainerLabels: correctly handles '=' inside values", () => {
  const raw = "database.url=postgres://user:pass@host/db?sslmode=disable,env=prod";
  const parsed = parseContainerLabels(raw);
  assert.equal(parsed["database.url"], "postgres://user:pass@host/db?sslmode=disable");
  assert.equal(parsed["env"], "prod");
});

test("parseContainerLabels: parses labels from fixture container", () => {
  const row = containersRaw.find((c) => (c.Labels || "").includes("com.docker.compose.project="));
  assert.ok(row, "the fixture must contain at least one Compose container");
  const labels = parseContainerLabels(row.Labels);
  assert.ok(labels["com.docker.compose.project"]);
  assert.ok(labels["com.docker.compose.service"]);
  // multi-file config labels stay intact (commas inside the value are not separators)
  const multi = containersRaw.find((c) => (c.Labels || "").includes("config_files=") && (c.Labels || "").includes(","));
  if (multi) {
    const parsed = parseContainerLabels(multi.Labels);
    const files = parsed["com.docker.compose.project.config_files"] || "";
    assert.ok(files.length > 0);
  }
});

test("validateDockerIdentifier: accepts valid docker identifiers", () => {
  assert.equal(validateDockerIdentifier("cv-mapa"), true);
  assert.equal(validateDockerIdentifier("node_aec-1"), true);
  assert.equal(validateDockerIdentifier("my.volume.name"), true);
  assert.equal(validateDockerIdentifier("sha256:1234abcd"), true);
});

test("validateDockerIdentifier: throws on invalid or unsafe identifiers", () => {
  assert.throws(() => validateDockerIdentifier(""), /non-empty string/);
  assert.throws(() => validateDockerIdentifier("test; rm -rf /"), /forbidden/);
  assert.throws(() => validateDockerIdentifier("container name with spaces"), /forbidden/);
  assert.throws(() => validateDockerIdentifier("foo$(whoami)"), /forbidden/);
  assert.throws(() => validateDockerIdentifier(null), /non-empty string/);
});

test("classifyDockerFile: identifies compose, dockerfile, and unknown files", () => {
  assert.equal(classifyDockerFile("compose.yaml"), "compose");
  assert.equal(classifyDockerFile("/path/to/docker-compose.yml"), "compose");
  assert.equal(classifyDockerFile("compose.override.yaml"), "compose");
  assert.equal(classifyDockerFile("Dockerfile"), "dockerfile");
  assert.equal(classifyDockerFile("Dockerfile.prod"), "dockerfile");
  assert.equal(classifyDockerFile("frontend.dockerfile"), "dockerfile");
  assert.equal(classifyDockerFile("package.json"), null);
  assert.equal(classifyDockerFile(""), null);
});

test("isSecretEnvKey: identifies secret vs non-secret environment keys", () => {
  assert.equal(isSecretEnvKey("PASSWORD"), true);
  assert.equal(isSecretEnvKey("DB_PASSWORD"), true);
  assert.equal(isSecretEnvKey("API_KEY"), true);
  assert.equal(isSecretEnvKey("PRIVATE_KEY"), true);
  assert.equal(isSecretEnvKey("JWT_SECRET"), true);
  assert.equal(isSecretEnvKey("AUTH_TOKEN"), true);
  assert.equal(isSecretEnvKey("DATABASE_URL"), true);
  assert.equal(isSecretEnvKey("CREDENTIALS"), true);

  assert.equal(isSecretEnvKey("PORT"), false);
  assert.equal(isSecretEnvKey("NODE_ENV"), false);
  assert.equal(isSecretEnvKey("HOST"), false);
  assert.equal(isSecretEnvKey("DEBUG"), false);
  assert.equal(isSecretEnvKey(""), false);
});

test("isPathInside: correctly checks path containment", () => {
  assert.equal(isPathInside("/home/user", "/home/user/project"), true);
  assert.equal(isPathInside("/home/user", "/home/user"), true);
  assert.equal(isPathInside("/home/user/", "/home/user/project/file.txt"), true);
  assert.equal(isPathInside("/home/user", "/home/user2"), false);
  assert.equal(isPathInside("/var/log", "/home/user"), false);
  assert.equal(isPathInside("", "/home/user"), false);
});

// ============================================================================
// 2. Tree Construction (buildContainerTree)
// ============================================================================

test("buildContainerTree: correctly groups projects from containers.ndjson and compose-ls.json", () => {
  const groups = buildContainerTree({
    containers: containersRaw,
    composeLs,
  });

  const projGroup = groups.find((g) => g.id === "projects");
  assert.ok(projGroup, "Compose Projects group should exist");

  const byName = new Map(projGroup.items.map((p) => [p.name, p]));

  // Assert expected counts from brief:
  // cv-mapa 3/3, home 1/1, kuma 1/1, node-aec 5/7, qstoes 2/2, tuya 1/2, whatsbot 3/3
  assert.equal(byName.get("cv-mapa")?.runningCount, 3);
  assert.equal(byName.get("cv-mapa")?.totalCount, 3);

  assert.equal(byName.get("home")?.runningCount, 1);
  assert.equal(byName.get("home")?.totalCount, 1);

  assert.equal(byName.get("kuma")?.runningCount, 1);
  assert.equal(byName.get("kuma")?.totalCount, 1);

  assert.equal(byName.get("node-aec")?.runningCount, 5);
  assert.equal(byName.get("node-aec")?.totalCount, 7);

  assert.equal(byName.get("qstoes")?.runningCount, 2);
  assert.equal(byName.get("qstoes")?.totalCount, 2);

  assert.equal(byName.get("tuya")?.runningCount, 1);
  assert.equal(byName.get("tuya")?.totalCount, 2);

  assert.equal(byName.get("whatsbot")?.runningCount, 3);
  assert.equal(byName.get("whatsbot")?.totalCount, 3);
});

test("parseComposeLsStatus: parses running and exited counts", () => {
  assert.deepEqual(parseComposeLsStatus("running(3)"), { running: 3, total: 3 });
  assert.deepEqual(parseComposeLsStatus("exited(2), running(5)"), { running: 5, total: 7 });
  assert.deepEqual(parseComposeLsStatus("created(1)"), { running: 0, total: 1 });
  assert.deepEqual(parseComposeLsStatus(""), { running: 0, total: 0 });
});

test("composeProjectNameFromFolder: normalizes the folder like Compose does", () => {
  assert.equal(composeProjectNameFromFolder("/work/mocitec"), "mocitec");
  assert.equal(composeProjectNameFromFolder("/work/My App"), "my-app");
  assert.equal(composeProjectNameFromFolder("/work/__Test__"), "test");
  assert.equal(composeProjectNameFromFolder(""), "compose");
});

test("buildHiddenTerminalArgs: starts a hidden terminal with argv after --", () => {
  assert.deepEqual(buildHiddenTerminalArgs(["docker", "compose", "up", "-d"], { cwd: "/work/app", machine: "rpi5" }), [
    "run",
    "--bg",
    "--json",
    "--no-parent",
    "--cwd",
    "/work/app",
    "--on",
    "rpi5",
    "--",
    "docker",
    "compose",
    "up",
    "-d",
  ]);
  assert.deepEqual(buildHiddenTerminalArgs(["docker", "ps"]), [
    "run",
    "--bg",
    "--json",
    "--no-parent",
    "--",
    "docker",
    "ps",
  ]);
});

test("parseHcTerminalAddress: reads the address and rejects junk", () => {
  assert.equal(parseHcTerminalAddress('{"address":"t1gz"}'), "t1gz");
  assert.equal(parseHcTerminalAddress("not json"), null);
  assert.equal(parseHcTerminalAddress('{"state":"live"}'), null);
});

test("parseHcWaitResult: reads ended and exit code", () => {
  assert.deepEqual(parseHcWaitResult('{"ended":true,"exit_code":3,"reason":"exit"}'), {
    ended: true,
    exitCode: 3,
    reason: "exit",
  });
  assert.deepEqual(parseHcWaitResult('{"ended":false}'), { ended: false, exitCode: null, reason: null });
  assert.equal(parseHcWaitResult("nope"), null);
});

test("stripAnsiCodes: removes color and progress escapes", () => {
  assert.equal(stripAnsiCodes("\u001b[32mok\u001b[0m"), "ok");
  assert.equal(stripAnsiCodes("plain"), "plain");
});

test("isLightColor: picks the matching spinner for the toast background", () => {
  assert.equal(isLightColor("#ffffff"), true);
  assert.equal(isLightColor("#fff"), true);
  assert.equal(isLightColor("#f5f5f5"), true);
  assert.equal(isLightColor("#000000"), false);
  assert.equal(isLightColor("#1c1d21"), false);
  assert.equal(isLightColor("#1c1d21ff"), false);
  assert.equal(isLightColor(""), false);
});

test("buildContainerTree: compose ls-only project keeps its counts and actions", () => {
  const groups = buildContainerTree({
    containers: [],
    composeLs: [
      {
        Name: "prizz_deep-dive-desktop-extension",
        Status: "running(1)",
        ConfigFiles: "/extensions/prizz/vm/docker-compose.yaml",
      },
    ],
  });

  const proj = groups.find((g) => g.id === "projects")?.items[0];
  assert.ok(proj);
  assert.equal(proj.name, "prizz_deep-dive-desktop-extension");
  assert.equal(proj.runningCount, 1);
  assert.equal(proj.totalCount, 1);
  assert.equal(proj.notCreated, false);
  assert.equal(proj.external, true);

  const menu = getProjectMenuItems(proj);
  assert.equal(menu.find((i) => i.id === "up")?.enabled, true);
  assert.equal(menu.find((i) => i.id === "down")?.enabled, true);
});

test("buildContainerTree: alternative compose files stay separate targets (DM-32)", () => {
  const discoveredCompose = [
    {
      project: "mocitec",
      displayName: "mocitec",
      filePath: "/work/mocitec/compose.yaml",
      files: ["/work/mocitec/compose.yaml"],
      folder: "/work/mocitec",
      config: { services: { web: { image: "mocitec-web" } } },
    },
    {
      project: "mocitec",
      displayName: "mocitec (dev)",
      filePath: "/work/mocitec/compose.dev.yaml",
      files: ["/work/mocitec/compose.dev.yaml"],
      folder: "/work/mocitec",
      config: { services: { web: { image: "mocitec-web-dev" } } },
    },
    {
      project: "mocitec",
      displayName: "mocitec (test)",
      filePath: "/work/mocitec/compose.test.yaml",
      files: ["/work/mocitec/compose.test.yaml"],
      folder: "/work/mocitec",
      config: { services: {} },
      configError: 'service "web-test" depends on undefined service "web": invalid compose project',
    },
  ];

  const items = buildContainerTree({
    containers: [],
    composeLs: [],
    discoveredCompose,
  }).find((g) => g.id === "projects")?.items;

  assert.deepEqual(items.map((p) => p.name), ["mocitec", "mocitec (dev)", "mocitec (test)"]);
  assert.equal(new Set(items.map((p) => p.key)).size, 3);

  const dev = items.find((p) => p.name === "mocitec (dev)");
  assert.deepEqual(dev.configFiles, ["/work/mocitec/compose.dev.yaml"]);

  const testProj = items.find((p) => p.name === "mocitec (test)");
  assert.match(testProj.configError, /undefined service/);
});

test("buildContainerTree: a running project only absorbs discovered files it actually uses", () => {
  const containers = [
    {
      ID: "c1",
      Names: "/mocitec-web-1",
      Labels:
        "com.docker.compose.project=mocitec,com.docker.compose.service=web,com.docker.compose.project.config_files=/work/mocitec/compose.dev.yaml,com.docker.compose.project.working_dir=/work/mocitec",
      State: "running",
      Status: "Up 2 minutes",
    },
  ];
  const discoveredCompose = [
    {
      project: "mocitec",
      displayName: "mocitec",
      filePath: "/work/mocitec/compose.yaml",
      files: ["/work/mocitec/compose.yaml"],
      folder: "/work/mocitec",
      config: { services: { web: { image: "mocitec-web" } } },
    },
    {
      project: "mocitec",
      displayName: "mocitec (dev)",
      filePath: "/work/mocitec/compose.dev.yaml",
      files: ["/work/mocitec/compose.dev.yaml"],
      folder: "/work/mocitec",
      config: { services: { web: { image: "mocitec-web-dev" } } },
    },
  ];

  const items = buildContainerTree({
    containers,
    composeLs: [],
    discoveredCompose,
  }).find((g) => g.id === "projects")?.items;

  const runtime = items.find((p) => p.name === "mocitec");
  assert.equal(runtime.runningCount, 1);
  assert.deepEqual(runtime.configFiles, ["/work/mocitec/compose.dev.yaml"]);

  const base = items.find((p) => p.name === "mocitec (compose.yaml)");
  assert.ok(base);
  assert.equal(base.notCreated, true);
  assert.deepEqual(base.configFiles, ["/work/mocitec/compose.yaml"]);
});

test("buildContainerTree: marks services left behind by a renamed compose service as orphans", () => {
  const labels = (service) =>
    `com.docker.compose.project=node-aec,com.docker.compose.service=${service},com.docker.compose.project.config_files=/work/node-aec/compose.dev.yaml,com.docker.compose.project.working_dir=/work/node-aec`;
  const containers = [
    {
      ID: "c-minio",
      Names: "/node-aec-minio-1",
      Labels: labels("minio"),
      State: "running",
      Status: "Up 47 hours",
    },
    {
      ID: "c-api",
      Names: "/node-aec-api-1",
      Labels: labels("api"),
      State: "running",
      Status: "Up 47 hours",
    },
  ];
  const discoveredCompose = [
    {
      project: "node-aec",
      filePath: "/work/node-aec/compose.dev.yaml",
      files: ["/work/node-aec/compose.dev.yaml"],
      folder: "/work/node-aec",
      config: { services: { api: {}, s3: {} } },
    },
  ];

  const proj = buildContainerTree({ containers, discoveredCompose })
    .find((g) => g.id === "projects")
    .items.find((p) => p.name === "node-aec");

  assert.equal(proj.services.find((s) => s.name === "minio")?.orphan, true);
  assert.equal(proj.services.find((s) => s.name === "api")?.orphan, false);
  assert.equal(proj.services.find((s) => s.name === "s3")?.notCreated, true);
  assert.equal(proj.orphanCount, 1);
});

test("buildContainerTree: keeps orphan detection conservative when a compose config failed", () => {
  const containers = [
    {
      ID: "c-old",
      Names: "/broken-old-1",
      Labels:
        "com.docker.compose.project=broken,com.docker.compose.service=old,com.docker.compose.project.config_files=/work/broken/compose.yaml,com.docker.compose.project.working_dir=/work/broken",
      State: "running",
      Status: "Up 1 minute",
    },
  ];
  const discoveredCompose = [
    {
      project: "broken",
      filePath: "/work/broken/compose.yaml",
      files: ["/work/broken/compose.yaml"],
      folder: "/work/broken",
      config: { services: {} },
      configError: "service depends on undefined service",
    },
  ];

  const proj = buildContainerTree({ containers, discoveredCompose })
    .find((g) => g.id === "projects")
    .items.find((p) => p.name === "broken");

  assert.equal(proj.services.find((s) => s.name === "old")?.orphan, false);
  assert.equal(proj.orphanCount, 0);
});

test("buildContainerTree: path aliases merge a symlinked discovered target into the runtime project", () => {
  const containers = [
    {
      ID: "c-minio",
      Names: "/p-minio-1",
      Labels:
        "com.docker.compose.project=p,com.docker.compose.service=minio,com.docker.compose.project.config_files=/alias/p/compose.dev.yaml,com.docker.compose.project.working_dir=/alias/p",
      State: "running",
      Status: "Up 47 hours",
    },
  ];
  const discoveredCompose = [
    {
      project: "p",
      filePath: "/real/p/compose.dev.yaml",
      files: ["/real/p/compose.dev.yaml"],
      folder: "/real/p",
      config: { services: { api: {}, s3: {} } },
    },
  ];
  const pathAliases = new Map([
    ["/alias/p", "/real/p"],
    ["/alias/p/compose.dev.yaml", "/real/p/compose.dev.yaml"],
  ]);

  const items = buildContainerTree({
    containers,
    discoveredCompose,
    spaceRoot: "/real",
    pathAliases,
  }).find((g) => g.id === "projects").items;

  assert.equal(items.length, 1);
  assert.equal(items[0].name, "p");
  assert.equal(items[0].inSpace, true);
  assert.deepEqual(items[0].configFiles, ["/real/p/compose.dev.yaml"]);
  assert.equal(items[0].services.find((s) => s.name === "minio")?.orphan, true);
  assert.equal(items[0].services.find((s) => s.name === "s3")?.notCreated, true);
});

test("buildContainerActionArgsForMany: batches container lifecycle commands", () => {
  assert.deepEqual(buildContainerActionArgsForMany("stop", ["a1", "b2"]), ["docker", "stop", "a1", "b2"]);
  assert.throws(() => buildContainerActionArgsForMany("stop", []), /At least one container/);
});

test("buildContainerTree: handles not-created services for discovered projects", () => {
  const discoveredCompose = [
    {
      project: "uncreated-proj",
      filePath: "/work/uncreated-proj/compose.yaml",
      folder: "/work/uncreated-proj",
      config: {
        services: {
          web: { image: "nginx:alpine", ports: ["80:80"] },
          db: { image: "postgres:16" },
        },
      },
    },
  ];

  const groups = buildContainerTree({
    containers: [],
    composeLs: [],
    discoveredCompose,
  });

  const projGroup = groups.find((g) => g.id === "projects");
  assert.ok(projGroup);
  const proj = projGroup.items.find((p) => p.name === "uncreated-proj");
  assert.ok(proj);
  assert.equal(proj.notCreated, true);
  assert.equal(proj.services.length, 2);
  assert.equal(proj.services[0].notCreated, true);
  assert.equal(proj.services[1].notCreated, true);
});

test("buildContainerTree: handles inactive-profile services", () => {
  const discoveredCompose = [
    {
      project: "profiles-proj",
      filePath: "/work/profiles-proj/compose.yaml",
      activeProfiles: ["frontend"],
      config: {
        services: {
          app: { image: "node:alpine", profiles: ["frontend"] },
          admin: { image: "adminer", profiles: ["tools"] },
        },
      },
    },
  ];

  const groups = buildContainerTree({
    containers: [],
    composeLs: [],
    discoveredCompose,
  });

  const proj = groups.find((g) => g.id === "projects")?.items.find((p) => p.name === "profiles-proj");
  assert.ok(proj);
  assert.equal(proj.services.length, 1);
  assert.equal(proj.services[0].name, "app");
  assert.equal(proj.inactiveProfiles.length, 1);
  assert.equal(proj.inactiveProfiles[0].name, "admin");
});

test("buildContainerTree: detects mixedSources when containers report different working dirs", () => {
  const mockContainers = [
    {
      ID: "c1",
      Names: "/c1",
      Labels: "com.docker.compose.project=mixed,com.docker.compose.project.working_dir=/dir/one",
      State: "running",
    },
    {
      ID: "c2",
      Names: "/c2",
      Labels: "com.docker.compose.project=mixed,com.docker.compose.project.working_dir=/dir/two",
      State: "running",
    },
  ];

  const groups = buildContainerTree({ containers: mockContainers });
  const proj = groups.find((g) => g.id === "projects")?.items.find((p) => p.name === "mixed");
  assert.ok(proj);
  assert.equal(proj.mixedSources, true);
});

test("buildContainerTree: scope 'space' filters out projects outside spaceRoot", () => {
  const groupsAll = buildContainerTree({
    containers: containersRaw,
    composeLs,
    scope: "all",
  });
  const allProjs = groupsAll.find((g) => g.id === "projects")?.items || [];
  assert.equal(allProjs.length, 7);

  const groupsSpace = buildContainerTree({
    containers: containersRaw,
    composeLs,
    scope: "space",
    spaceRoot: "/srv/kuma",
  });
  const spaceProjs = groupsSpace.find((g) => g.id === "projects")?.items || [];
  assert.equal(spaceProjs.length, 1);
  assert.equal(spaceProjs[0].name, "kuma");
});

test("buildContainerTree: scope 'space' shows only projects in the current folder, not nested siblings (DM-36)", () => {
  const discoveredCompose = [
    {
      project: "here",
      filePath: "/work/current/compose.yaml",
      files: ["/work/current/compose.yaml"],
      folder: "/work/current",
      config: { services: { web: { image: "here-web" } } },
    },
    {
      project: "sibling",
      filePath: "/work/current/sibling/compose.yaml",
      files: ["/work/current/sibling/compose.yaml"],
      folder: "/work/current/sibling",
      config: { services: { web: { image: "sibling-web" } } },
    },
  ];
  const items = buildContainerTree({
    containers: [],
    composeLs: [],
    discoveredCompose,
    scope: "space",
    spaceRoot: "/work/current",
  }).find((g) => g.id === "projects")?.items;
  assert.deepEqual(items.map((p) => p.name), ["here"]);

  // Under All, the sibling still appears and keeps its "this space" badge.
  const allItems = buildContainerTree({
    containers: [],
    composeLs: [],
    discoveredCompose,
    scope: "all",
    spaceRoot: "/work/current",
  }).find((g) => g.id === "projects")?.items;
  assert.equal(allItems.length, 2);
  assert.equal(allItems.find((p) => p.name === "sibling").inSpace, true);
});

test("buildContainerTree: text filter matches container name, image, or project", () => {
  const groups = buildContainerTree({
    containers: containersRaw,
    composeLs,
    filter: "kuma",
  });
  const projs = groups.find((g) => g.id === "projects")?.items || [];
  assert.equal(projs.length, 1);
  assert.equal(projs[0].name, "kuma");
});

test("buildContainerTree: isolates standalone and dockerfile containers", () => {
  const mockContainers = [
    {
      ID: "sa1",
      Names: "/standalone-ctr",
      Image: "redis:alpine",
      State: "running",
      Labels: "",
    },
    {
      ID: "df1",
      Names: "/df-ctr",
      Image: "custom:latest",
      State: "running",
      Labels: "herdr.docker-manager.source=/path/to/Dockerfile",
    },
  ];

  const groups = buildContainerTree({
    containers: mockContainers,
    discoveredDockerfiles: [{ filePath: "/path/to/Dockerfile", relativePath: "Dockerfile" }],
  });

  const saGroup = groups.find((g) => g.id === "standalone");
  assert.ok(saGroup);
  assert.equal(saGroup.items.length, 1);
  assert.equal(saGroup.items[0].name, "standalone-ctr");

  const dfGroup = groups.find((g) => g.id === "dockerfiles");
  assert.ok(dfGroup);
  assert.equal(dfGroup.items.length, 1);
  assert.equal(dfGroup.items[0].containers.length, 1);
});

// ============================================================================
// 3. Argv Builders - Compose
// ============================================================================

test("buildComposeArgs: builds base compose command with project and files", () => {
  const target = {
    project: "myproj",
    workingDir: "/app",
    configFiles: ["/app/compose.yaml", "/app/compose.override.yaml"],
  };
  const args = buildComposeArgs(target, ["ps"]);
  assert.deepEqual(args, [
    "compose",
    "-p",
    "myproj",
    "--project-directory",
    "/app",
    "-f",
    "/app/compose.yaml",
    "-f",
    "/app/compose.override.yaml",
    "ps",
  ]);
});

test("buildComposeUpArgs: builds compose up -d args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeUpArgs(target), ["compose", "-p", "myproj", "up", "-d"]);
  assert.deepEqual(buildComposeUpArgs(target, { build: true, service: "web" }), [
    "compose",
    "-p",
    "myproj",
    "up",
    "-d",
    "--build",
    "web",
  ]);
});

test("buildComposeDownArgs: builds compose down args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeDownArgs(target), ["compose", "-p", "myproj", "down"]);
  assert.deepEqual(buildComposeDownArgs(target, { volumes: true }), [
    "compose",
    "-p",
    "myproj",
    "down",
    "-v",
  ]);
});

test("buildComposeStartArgs: builds compose start args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeStartArgs(target), ["compose", "-p", "myproj", "start"]);
  assert.deepEqual(buildComposeStartArgs(target, "web"), ["compose", "-p", "myproj", "start", "web"]);
});

test("buildComposeStopArgs: builds compose stop args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeStopArgs(target), ["compose", "-p", "myproj", "stop"]);
  assert.deepEqual(buildComposeStopArgs(target, "api"), ["compose", "-p", "myproj", "stop", "api"]);
});

test("buildComposeRestartArgs: builds compose restart args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeRestartArgs(target), ["compose", "-p", "myproj", "restart"]);
  assert.deepEqual(buildComposeRestartArgs(target, "db"), ["compose", "-p", "myproj", "restart", "db"]);
});

test("buildComposePullArgs: builds compose pull args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposePullArgs(target), ["compose", "-p", "myproj", "pull"]);
  assert.deepEqual(buildComposePullArgs(target, "worker"), [
    "compose",
    "-p",
    "myproj",
    "pull",
    "worker",
  ]);
});

test("buildComposeBuildArgs: builds compose build args", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeBuildArgs(target), ["compose", "-p", "myproj", "build"]);
  assert.deepEqual(buildComposeBuildArgs(target, "web"), ["compose", "-p", "myproj", "build", "web"]);
});

test("buildComposeRebuildArgs: builds force rebuild argv", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeRebuildArgs(target, "web"), [
    "compose",
    "-p",
    "myproj",
    "up",
    "-d",
    "--build",
    "--force-recreate",
    "--no-deps",
    "web",
  ]);
});

test("buildComposeRecreateArgs: builds force recreate argv", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeRecreateArgs(target, "web"), [
    "compose",
    "-p",
    "myproj",
    "up",
    "-d",
    "--force-recreate",
    "--no-deps",
    "web",
  ]);
});

test("buildComposeRmArgs: builds rm argv", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeRmArgs(target, "web"), [
    "compose",
    "-p",
    "myproj",
    "rm",
    "-s",
    "-f",
    "web",
  ]);
});

test("buildComposeLogsArgs: builds compose logs argv with tail", () => {
  const target = { project: "myproj" };
  assert.deepEqual(buildComposeLogsArgs(target, null, 200), [
    "docker",
    "compose",
    "-p",
    "myproj",
    "logs",
    "-f",
    "--tail",
    "200",
  ]);
  assert.deepEqual(buildComposeLogsArgs(target, "api", 500), [
    "docker",
    "compose",
    "-p",
    "myproj",
    "logs",
    "-f",
    "--tail",
    "500",
    "api",
  ]);
});

// ============================================================================
// 4. Argv Builders - Container & Dockerfile
// ============================================================================

test("buildContainerLogsArgs: builds docker logs argv", () => {
  assert.deepEqual(buildContainerLogsArgs("ctr123", 100), [
    "docker",
    "logs",
    "-f",
    "--tail",
    "100",
    "ctr123",
  ]);
});

test("buildContainerShellArgs: auto fallback, bash, and sh", () => {
  assert.deepEqual(buildContainerShellArgs("ctr123", "bash"), [
    "docker",
    "exec",
    "-it",
    "ctr123",
    "bash",
  ]);
  assert.deepEqual(buildContainerShellArgs("ctr123", "sh"), [
    "docker",
    "exec",
    "-it",
    "ctr123",
    "sh",
  ]);
  const autoArgs = buildContainerShellArgs("ctr123", "auto");
  assert.equal(autoArgs[0], "docker");
  assert.equal(autoArgs[1], "exec");
  assert.equal(autoArgs[autoArgs.length - 1], "command -v bash >/dev/null 2>&1 && exec bash || exec sh");
});

test("buildContainerActionArgs: supports lifecycle actions and rejects invalid actions", () => {
  assert.deepEqual(buildContainerActionArgs("start", "c1"), ["docker", "start", "c1"]);
  assert.deepEqual(buildContainerActionArgs("stop", "c1"), ["docker", "stop", "c1"]);
  assert.deepEqual(buildContainerActionArgs("restart", "c1"), ["docker", "restart", "c1"]);
  assert.deepEqual(buildContainerActionArgs("pause", "c1"), ["docker", "pause", "c1"]);
  assert.deepEqual(buildContainerActionArgs("unpause", "c1"), ["docker", "unpause", "c1"]);
  assert.deepEqual(buildContainerActionArgs("kill", "c1"), ["docker", "kill", "c1"]);
  assert.throws(() => buildContainerActionArgs("invalid", "c1"), /Invalid/);
});

test("buildContainerRmArgs: standard vs force removal", () => {
  assert.deepEqual(buildContainerRmArgs("c1"), ["docker", "rm", "c1"]);
  assert.deepEqual(buildContainerRmArgs("c1", { force: true }), ["docker", "rm", "-f", "c1"]);
  assert.deepEqual(buildContainerRmArgs(["c1", "c2"], { force: true }), ["docker", "rm", "-f", "c1", "c2"]);
});

test("parseDockerfileExpose: extracts valid exposed ports", () => {
  const dockerfile = `
FROM node:20-alpine
WORKDIR /app
EXPOSE 3000 8080/tcp
EXPOSE 9000
# EXPOSE 9999
CMD ["node", "server.js"]
`;
  const ports = parseDockerfileExpose(dockerfile);
  assert.deepEqual(ports, ["3000", "8080", "9000"]);
});

test("buildDockerfileBuildArgs: builds build argv with context and build args", () => {
  const args = buildDockerfileBuildArgs({
    filePath: "/work/src/Dockerfile",
    tag: "myapp:dev",
    buildArgs: { NODE_ENV: "production", PORT: "3000" },
  });
  assert.deepEqual(args, [
    "build",
    "-t",
    "myapp:dev",
    "-f",
    "/work/src/Dockerfile",
    "--build-arg",
    "NODE_ENV=production",
    "--build-arg",
    "PORT=3000",
    "/work/src",
  ]);
});

test("buildDockerfileRunArgs: includes herdr source label, ports, and env file", () => {
  const args = buildDockerfileRunArgs({
    filePath: "/work/Dockerfile",
    tag: "myapp:dev",
    containerName: "my-running-app",
    ports: ["3000:3000", "8080:8080"],
    envFile: "/work/.env",
    detached: true,
  });

  assert.deepEqual(args, [
    "run",
    "-d",
    "--name",
    "my-running-app",
    "--label",
    "herdr.docker-manager.source=/work/Dockerfile",
    "-p",
    "3000:3000",
    "-p",
    "8080:8080",
    "--env-file",
    "/work/.env",
    "myapp:dev",
  ]);

  const rmArgs = buildDockerfileRunArgs({
    filePath: "/work/Dockerfile",
    tag: "myapp:dev",
    containerName: "my-app",
    detached: false,
  });
  assert.ok(rmArgs.includes("--rm"));
});

// ============================================================================
// 5. Argv Builders - Volume, Image, Network, System
// ============================================================================

test("buildVolumeInspectArgs: returns volume inspect argv", () => {
  assert.deepEqual(buildVolumeInspectArgs("my-vol"), [
    "volume",
    "inspect",
    "--format",
    "{{json .}}",
    "my-vol",
  ]);
});

test("buildVolumeBrowseArgs: returns read-only alpine shell argv", () => {
  assert.deepEqual(buildVolumeBrowseArgs("my-vol"), [
    "docker",
    "run",
    "--rm",
    "-it",
    "-v",
    "my-vol:/data:ro",
    "-w",
    "/data",
    "alpine:3",
    "sh",
  ]);
});

test("buildVolumeBackupArgs: returns tar backup command", () => {
  const args = buildVolumeBackupArgs("data-vol", "/home/backups", "data.tar.gz");
  assert.deepEqual(args, [
    "run",
    "--rm",
    "-v",
    "data-vol:/data:ro",
    "-v",
    "/home/backups:/backup",
    "alpine:3",
    "tar",
    "czf",
    "/backup/data.tar.gz",
    "-C",
    "/data",
    ".",
  ]);
});

test("buildVolumeRestoreArgs: returns restore command with safe cleanup", () => {
  const args = buildVolumeRestoreArgs("data-vol", "/home/backups", "data.tar.gz");
  assert.equal(args[0], "run");
  assert.ok(args.includes("data-vol:/data"));
  assert.ok(args.includes("/home/backups:/backup:ro"));
  assert.ok(args[args.length - 1].includes('tar xzf "/backup/data.tar.gz" -C /data'));
});

test("buildVolumeCloneArgs: returns createArgs and copyArgs", () => {
  const plan = buildVolumeCloneArgs("vol-src", "vol-dst");
  assert.deepEqual(plan.createArgs, ["volume", "create", "vol-dst"]);
  assert.deepEqual(plan.copyArgs, [
    "run",
    "--rm",
    "-v",
    "vol-src:/from:ro",
    "-v",
    "vol-dst:/to",
    "alpine:3",
    "sh",
    "-c",
    "cp -a /from/. /to/",
  ]);
});

test("buildVolumePruneArgs: supports standard and --all prune", () => {
  assert.deepEqual(buildVolumePruneArgs(false), ["volume", "prune", "-f"]);
  assert.deepEqual(buildVolumePruneArgs(true), ["volume", "prune", "-f", "--all"]);
});

test("buildImageHistoryArgs: returns image history argv", () => {
  assert.deepEqual(buildImageHistoryArgs("img123"), [
    "image",
    "history",
    "--no-trunc",
    "--format",
    "{{json .}}",
    "img123",
  ]);
});

test("buildImagePruneArgs: supports standard (dangling) and all unused images", () => {
  assert.deepEqual(buildImagePruneArgs(), ["image", "prune", "-f"]);
  assert.deepEqual(buildImagePruneArgs({ all: true }), ["image", "prune", "-f", "-a"]);
});

test("buildImageRmArgs: standard vs force removal", () => {
  assert.deepEqual(buildImageRmArgs("img123"), ["image", "rm", "img123"]);
  assert.deepEqual(buildImageRmArgs("img123", { force: true }), ["image", "rm", "-f", "img123"]);
});

test("buildNetworkInspectArgs: returns network inspect argv", () => {
  assert.deepEqual(buildNetworkInspectArgs("net123"), [
    "network",
    "inspect",
    "--format",
    "{{json .}}",
    "net123",
  ]);
});

test("buildNetworkPruneArgs: returns network prune argv", () => {
  assert.deepEqual(buildNetworkPruneArgs(), ["network", "prune", "-f"]);
});

test("buildNetworkRmArgs: returns network rm argv", () => {
  assert.deepEqual(buildNetworkRmArgs("net123"), ["network", "rm", "net123"]);
});

test("buildSystemDfArgs: standard vs verbose", () => {
  assert.deepEqual(buildSystemDfArgs(), ["system", "df", "--format", "{{json .}}"]);
  assert.deepEqual(buildSystemDfArgs({ verbose: true }), ["system", "df", "-v", "--format", "json"]);
});

test("buildBuilderPruneArgs: standard vs olderThan7d filter", () => {
  assert.deepEqual(buildBuilderPruneArgs(), ["builder", "prune", "-f"]);
  assert.deepEqual(buildBuilderPruneArgs({ olderThan7d: true }), [
    "builder",
    "prune",
    "-f",
    "--filter",
    "until=168h",
  ]);
});

// ============================================================================
// 6. Menus and Confirmation
// ============================================================================

test("getProjectMenuItems: disabled/enabled states reflect project status", () => {
  const runningProj = {
    name: "web",
    runningCount: 2,
    totalCount: 2,
    configFiles: ["/compose.yaml"],
    workingDirs: ["/"],
  };
  const items = getProjectMenuItems(runningProj);
  const startItem = items.find((i) => i.id === "start");
  const stopItem = items.find((i) => i.id === "stop");
  assert.equal(startItem?.enabled, false); // already running
  assert.equal(stopItem?.enabled, true);

  const stoppedProj = {
    name: "web",
    runningCount: 0,
    totalCount: 2,
    configFiles: ["/compose.yaml"],
    workingDirs: ["/"],
  };
  const stoppedItems = getProjectMenuItems(stoppedProj);
  assert.equal(stoppedItems.find((i) => i.id === "start")?.enabled, true);
  assert.equal(stoppedItems.find((i) => i.id === "stop")?.enabled, false);
});

test("getServiceMenuItems: includes port actions and reflects service state", () => {
  const service = {
    name: "api",
    runningCount: 1,
    totalCount: 1,
    containers: [
      {
        id: "c1",
        ports: "0.0.0.0:8080->80/tcp",
      },
    ],
  };
  const project = { name: "myproj", configFiles: ["/compose.yaml"] };
  const items = getServiceMenuItems(service, project);

  const portItem = items.find((i) => i.id === "open-port:8080");
  assert.ok(portItem);
  assert.equal(portItem.enabled, true);

  const rebuildItem = items.find((i) => i.id === "rebuild");
  assert.equal(rebuildItem?.enabled, true);
});

test("getServiceMenuItems: orphan services disable compose-only actions", () => {
  const service = {
    kind: "service",
    name: "minio",
    orphan: true,
    runningCount: 1,
    totalCount: 1,
    notCreated: false,
    containers: [{ id: "c1", ports: "0.0.0.0:9000->9000/tcp" }],
  };
  const project = { name: "node-aec", configFiles: ["/work/node-aec/compose.dev.yaml"] };
  const items = getServiceMenuItems(service, project);

  assert.equal(items.find((i) => i.id === "logs")?.enabled, true);
  assert.equal(items.find((i) => i.id === "stop")?.enabled, true);
  assert.equal(items.find((i) => i.id === "up")?.enabled, false);
  assert.equal(items.find((i) => i.id === "up")?.disabledReason, "service not in compose config");
  assert.equal(items.find((i) => i.id === "rebuild")?.enabled, false);
  assert.equal(items.find((i) => i.id === "recreate")?.enabled, false);
  assert.equal(items.find((i) => i.id === "remove")?.label, "Remove orphan container(s)");
});

test("buildConfirmationSpec: explains orphan removal", () => {
  const spec = buildConfirmationSpec("remove", { kind: "service", project: "node-aec", name: "minio", orphan: true });
  assert.match(spec.title, /Orphan/);
  assert.match(spec.message, /no longer declares/);
});

test("getContainerMenuItems: returns lifecycle items for container", () => {
  const running = { id: "c1", shortId: "c1", running: true, state: "running" };
  const rItems = getContainerMenuItems(running);
  assert.equal(rItems.find((i) => i.id === "start")?.enabled, false);
  assert.equal(rItems.find((i) => i.id === "stop")?.enabled, true);

  const stopped = { id: "c2", shortId: "c2", running: false, state: "exited" };
  const sItems = getContainerMenuItems(stopped);
  assert.equal(sItems.find((i) => i.id === "start")?.enabled, true);
  assert.equal(sItems.find((i) => i.id === "stop")?.enabled, false);
});

test("getImageMenuItems: reflects dangling vs in-use state", () => {
  const inUse = { id: "img1", dangling: false, usedByRunningContainer: true };
  const inUseItems = getImageMenuItems(inUse);
  assert.equal(inUseItems.find((i) => i.id === "remove-image")?.enabled, false);

  const unused = { id: "img2", dangling: true, usedByRunningContainer: false };
  const unusedItems = getImageMenuItems(unused);
  assert.equal(unusedItems.find((i) => i.id === "remove-image")?.enabled, true);
});

test("getVolumeMenuItems: reflects in-use state", () => {
  const inUse = { name: "vol1", inUse: true, usedByRunningContainer: true };
  const inUseItems = getVolumeMenuItems(inUse);
  assert.equal(inUseItems.find((i) => i.id === "remove-volume")?.enabled, false);

  const unused = { name: "vol2", inUse: false, usedByRunningContainer: false };
  const unusedItems = getVolumeMenuItems(unused);
  assert.equal(unusedItems.find((i) => i.id === "remove-volume")?.enabled, true);
});

test("getNetworkMenuItems: built-in networks cannot be removed", () => {
  const bridgeNet = { name: "bridge", id: "n1", builtIn: true, connectedCount: 0 };
  const bridgeItems = getNetworkMenuItems(bridgeNet);
  assert.equal(bridgeItems.find((i) => i.id === "remove-network")?.enabled, false);

  const customNet = { name: "custom", id: "n2", builtIn: false, connectedCount: 0 };
  const customItems = getNetworkMenuItems(customNet);
  assert.equal(customItems.find((i) => i.id === "remove-network")?.enabled, true);
});

test("getDockerfileMenuItems: rebuild requires prior run config", () => {
  const withoutRun = getDockerfileMenuItems({ filePath: "/Dockerfile" }, null);
  assert.equal(withoutRun.find((i) => i.id === "rebuild-replace")?.enabled, false);

  const withRun = getDockerfileMenuItems({ filePath: "/Dockerfile" }, { tag: "test:latest" });
  assert.equal(withRun.find((i) => i.id === "rebuild-replace")?.enabled, true);
});

test("buildConfirmationSpec: distinguishes typed vs plain confirmation", () => {
  const plainSpec = buildConfirmationSpec("down", { name: "myproj" });
  assert.equal(plainSpec.typedTarget, null);
  assert.equal(plainSpec.destructive, true);

  const typedSpec = buildConfirmationSpec("down-volumes", { name: "myproj" });
  assert.equal(typedSpec.typedTarget, "myproj");
  assert.equal(typedSpec.destructive, true);
});

test("buildGranularPrunePlan: generates correct prune commands and typed confirm flags", () => {
  const planSafe = buildGranularPrunePlan({ containers: true, buildCache: true });
  assert.equal(planSafe.requiresTypedConfirm, false);
  assert.equal(planSafe.commands.length, 2);

  const planRisky = buildGranularPrunePlan({ volumes: true, unusedImages: true });
  assert.equal(planRisky.requiresTypedConfirm, true);
  assert.equal(planRisky.highWarning, true);
});

// ============================================================================
// 7. Inspection Normalization
// ============================================================================

test("normalizeContainerInspect: normalizes inspect-container.json fixture correctly", () => {
  const raw = inspectContainer[0];
  const norm = normalizeContainerInspect(raw);

  assert.equal(norm.name, "fixture-container");
  assert.equal(norm.id, raw.Id);
  assert.equal(norm.shortId, raw.Id.slice(0, 12));
  assert.equal(norm.state.status, "running");
  assert.equal(norm.health.status, "healthy");
  assert.equal(norm.restartPolicy.name, "unless-stopped");
  assert.equal(norm.workingDir, "/");
  assert.deepEqual(norm.composeFiles, ["/srv/cv-mapa/compose.yaml"]);
  assert.ok(Array.isArray(norm.mounts));
  assert.ok(Array.isArray(norm.networks));
  assert.ok(Array.isArray(norm.ports));
});

test("normalizeContainerInspect: masks secret environment variables", () => {
  const raw = {
    Id: "1234567890ab",
    Name: "/test",
    Config: {
      Env: [
        "NODE_ENV=production",
        "DATABASE_URL=postgres://user:secret@localhost:5432/db",
        "API_SECRET_KEY=abcdef123456",
        "PORT=8080",
      ],
    },
  };
  const norm = normalizeContainerInspect(raw);
  const byKey = new Map(norm.env.map((e) => [e.key, e]));
  assert.equal(byKey.get("NODE_ENV")?.secret, false);
  assert.equal(byKey.get("DATABASE_URL")?.secret, true);
  assert.equal(byKey.get("API_SECRET_KEY")?.secret, true);
  assert.equal(byKey.get("PORT")?.secret, false);
});

test("normalizeImageInspect: normalizes image inspect data and history", () => {
  const raw = {
    Id: "sha256:7f8c0570b555845cb06fa835a2d0eb274bfbfd107a61d1e4e2079bb48de16bc4",
    RepoTags: ["node:22-alpine"],
    RepoDigests: ["node@sha256:..."],
    Created: "2026-11-01T00:00:00Z",
    Size: 150000000,
    Architecture: "amd64",
    Os: "linux",
    Config: {
      Cmd: ["node"],
      Env: ["NODE_VERSION=22.23.4"],
      ExposedPorts: { "3000/tcp": {} },
    },
  };
  const norm = normalizeImageInspect(raw);
  assert.equal(norm.id, raw.Id);
  assert.equal(norm.shortId, "7f8c0570b555");
  assert.deepEqual(norm.repoTags, ["node:22-alpine"]);
  assert.equal(norm.architecture, "amd64");
  assert.equal(norm.os, "linux");
  assert.deepEqual(norm.config.exposedPorts, ["3000/tcp"]);

  const fixtureNorm = normalizeImageInspect(imagesRaw[0]);
  assert.ok(fixtureNorm.id || fixtureNorm.shortId);
});

test("normalizeVolumeInspect: normalizes volume inspect data", () => {
  const raw = volumesRaw[0];
  const norm = normalizeVolumeInspect(raw);
  assert.ok(norm.name);
  assert.ok(norm.driver);
  assert.ok(norm.mountpoint);
});

test("normalizeNetworkInspect: normalizes network inspect data", () => {
  const raw = {
    Id: "network1234567890abcdef",
    Name: "custom-net",
    Driver: "bridge",
    Scope: "local",
    Internal: false,
    Attachable: true,
    Containers: {
      "c1-long-id": {
        Name: "/my-container",
        IPv4Address: "172.20.0.2/16",
      },
    },
    IPAM: {
      Driver: "default",
      Config: [{ Subnet: "172.20.0.0/16", Gateway: "172.20.0.1" }],
    },
  };
  const norm = normalizeNetworkInspect(raw);
  assert.equal(norm.id, raw.Id);
  assert.equal(norm.shortId, "network12345");
  assert.equal(norm.name, "custom-net");
  assert.equal(norm.driver, "bridge");
  assert.equal(norm.internal, false);
  assert.equal(norm.containers.length, 1);
  assert.equal(norm.containers[0].name, "my-container");

  const fixtureNorm = normalizeNetworkInspect(networksRaw[0]);
  assert.ok(fixtureNorm.name);
});

// ============================================================================
// 8. Parsing Helpers and Utilities
// ============================================================================

test("parseComposeConfigJson: extracts project services and ports", () => {
  const stdout = JSON.stringify({
    name: "mockapp",
    services: {
      web: {
        image: "nginx:latest",
        ports: [{ published: "80", target: 80 }],
        depends_on: ["db"],
      },
      db: {
        image: "postgres:15",
      },
    },
  });

  const parsed = parseComposeConfigJson(stdout);
  assert.equal(parsed.projectName, "mockapp");
  assert.ok(parsed.services.web);
  assert.equal(parsed.services.web.image, "nginx:latest");
  assert.deepEqual(parsed.services.web.dependsOn, ["db"]);
  assert.ok(parsed.services.db);
});

test("parseSystemDf: parses system-df.ndjson fixture into typed records", () => {
  const df = parseSystemDf(systemDfRaw);
  assert.ok(df.images);
  assert.ok(df.containers);
  assert.ok(df.volumes);
  assert.ok(df.buildCache);
  assert.equal(df.images.totalCount > 0, true);
});

test("parseSystemDfVerbose: parses system-df-v.json fixture into structured records", () => {
  const dfV = parseSystemDfVerbose(systemDfVRaw);
  assert.ok(Array.isArray(dfV.topImages));
  assert.ok(Array.isArray(dfV.topVolumes));
  assert.ok(Array.isArray(dfV.topContainers));
  assert.ok(dfV.topImages.length > 0);
  assert.ok(dfV.topVolumes.length > 0);
});

test("parseDockerSizeBytes: parses B, kB, MB, GB, TB, and 0B accurately", () => {
  assert.equal(parseDockerSizeBytes("0B"), 0);
  assert.equal(parseDockerSizeBytes("0"), 0);
  assert.equal(parseDockerSizeBytes("500B"), 500);
  assert.equal(parseDockerSizeBytes("10kB"), 10000);
  assert.equal(parseDockerSizeBytes("10KiB"), 10240);
  assert.equal(parseDockerSizeBytes("2MB"), 2000000);
  assert.equal(parseDockerSizeBytes("2MiB"), 2097152);
  assert.equal(parseDockerSizeBytes("1.5GB"), 1500000000);
  assert.equal(parseDockerSizeBytes("1GiB"), 1073741824);
  assert.equal(parseDockerSizeBytes("1TB"), 1000000000000);
  assert.equal(parseDockerSizeBytes(12345), 12345);
});

test("resolveDockerMenuPosition: zooms and clamps inside the panel", () => {
  const zoomed = resolveDockerMenuPosition({
    localPosition: { x: 100, y: 100 },
    bounds: { x: 0, y: 0, width: 600, height: 600 },
    zoom: 2,
    menuWidth: 100,
    menuHeight: 100,
  });
  assert.equal(zoomed.x, 50);
  assert.equal(zoomed.y, 50);

  const edge = resolveDockerMenuPosition({
    localPosition: { x: 580, y: 580 },
    bounds: { x: 0, y: 0, width: 600, height: 600 },
    zoom: 1,
    menuWidth: 100,
    menuHeight: 100,
  });
  assert.ok(edge.x + 100 <= 592, `x ${edge.x} overflows the panel`);
  assert.ok(edge.y + 100 <= 592, `y ${edge.y} overflows the panel`);

  const leakedWindow = resolveDockerMenuPosition({
    event: { position: { x: 1400, y: 900 }, bounds: { x: 900, y: 100, width: 400, height: 400 } },
    zoom: 1,
    menuWidth: 100,
    menuHeight: 100,
  });
  assert.equal(leakedWindow.x, 120);
  assert.equal(leakedWindow.y, 120);
});

test("clampMenuPosition: clamps correctly to all four edges", () => {
  // Within bounds
  const posNormal = clampMenuPosition(100, 100, 200, 200, 500, 500);
  assert.equal(posNormal.x, 100);
  assert.equal(posNormal.y, 100);

  // Exceeds right edge
  const posRight = clampMenuPosition(450, 100, 200, 200, 500, 500);
  assert.ok(posRight.x + 200 <= 500);

  // Exceeds bottom edge
  const posBottom = clampMenuPosition(100, 450, 200, 200, 500, 500);
  assert.ok(posBottom.y + 200 <= 500);

  // Exceeds left/top edge (negative)
  const posTopLeft = clampMenuPosition(-20, -20, 200, 200, 500, 500);
  assert.ok(posTopLeft.x >= 8);
  assert.ok(posTopLeft.y >= 8);
});

test("findExistingActionTerminal: matches terminal in same space", () => {
  const terminals = [
    { name: "term1", title: "Docker logs: web", space: "sp1" },
    { name: "term2", title: "Docker logs: api", space: "sp2" },
  ];
  assert.equal(findExistingActionTerminal(terminals, "sp1", "Docker logs: web")?.name, "term1");
  assert.equal(findExistingActionTerminal(terminals, "sp2", "Docker logs: web"), null);
});

test("resolveServiceContainerId: resolves latest running container id", () => {
  const containers = [
    { id: "c_stopped", project: "myproj", service: "web", State: "exited" },
    { id: "c_running", project: "myproj", service: "web", State: "running" },
  ];
  const resolved = resolveServiceContainerId(containers, "myproj", "web", "fallback");
  assert.equal(resolved, "c_running");

  const fallback = resolveServiceContainerId([], "myproj", "web", "fallback");
  assert.equal(fallback, "fallback");
});

test("matchDockerRequestTarget: matches compose project or dockerfile", () => {
  const tree = [
    {
      kind: "project",
      name: "myproj",
      configFiles: ["/app/compose.yaml"],
      workingDirs: ["/app"],
      composeBasenames: "compose.yaml",
    },
    {
      kind: "dockerfile",
      filePath: "/app/Dockerfile",
      relativePath: "Dockerfile",
    },
  ];

  const composeMatch = matchDockerRequestTarget({ kind: "compose", file: "/app/compose.yaml" }, tree);
  assert.equal(composeMatch?.target?.name, "myproj");

  const dfMatch = matchDockerRequestTarget({ kind: "dockerfile", file: "/app/Dockerfile" }, tree);
  assert.equal(dfMatch?.target?.filePath, "/app/Dockerfile");
});

test("isAnonymousVolume: detects 64-character hex strings", () => {
  assert.equal(
    isAnonymousVolume("7f8c0570b555845cb06fa835a2d0eb274bfbfd107a61d1e4e2079bb48de16bc4"),
    true
  );
  assert.equal(isAnonymousVolume("my-named-volume"), false);
  assert.equal(isAnonymousVolume("short123"), false);
  assert.equal(isAnonymousVolume(""), false);
});

test("groupDiscoveredComposeFiles: groups primary and override files", () => {
  const files = [
    "/projects/app1/compose.yaml",
    "/projects/app1/compose.override.yaml",
    "/projects/app2/docker-compose.yml",
  ];
  const groups = groupDiscoveredComposeFiles(files);
  assert.equal(groups.length, 2);

  const app1 = groups.find((g) => g.folder === "/projects/app1");
  assert.ok(app1);
  assert.equal(app1.isOverride, true);
  assert.equal(app1.files.length, 2);

  const app2 = groups.find((g) => g.folder === "/projects/app2");
  assert.ok(app2);
  assert.equal(app2.isOverride, false);
  assert.equal(app2.files.length, 1);
});

test("parseComposeFileFromEnv: parses COMPOSE_FILE and COMPOSE_PATH_SEPARATOR", () => {
  const env = [
    "# comment",
    "NODE_ENV=development",
    "COMPOSE_FILE=compose.yaml:compose.dev.yaml",
  ].join("\n");
  assert.deepEqual(parseComposeFileFromEnv(env, "/workspaces/gladcode2"), [
    "/workspaces/gladcode2/compose.yaml",
    "/workspaces/gladcode2/compose.dev.yaml",
  ]);

  const customSep = [
    "COMPOSE_PATH_SEPARATOR=;",
    'export COMPOSE_FILE="./compose.yaml;compose.dev.yaml"',
  ].join("\n");
  assert.deepEqual(parseComposeFileFromEnv(customSep, "/app"), [
    "/app/compose.yaml",
    "/app/compose.dev.yaml",
  ]);

  assert.deepEqual(parseComposeFileFromEnv("NODE_ENV=production\n", "/app"), []);
});

test("groupDiscoveredComposeFiles: respects COMPOSE_FILE from .env and keeps unlisted variants", () => {
  const files = [
    "/workspaces/gladcode2/compose.yaml",
    "/workspaces/gladcode2/compose.dev.yaml",
    "/workspaces/gladcode2/compose.test.yaml",
  ];
  const envMap = new Map([
    [
      "/workspaces/gladcode2",
      ["/workspaces/gladcode2/compose.yaml", "/workspaces/gladcode2/compose.dev.yaml"],
    ],
  ]);
  const groups = groupDiscoveredComposeFiles(files, envMap);
  assert.equal(groups.length, 2);

  const mainGroup = groups.find((g) => !g.isVariant);
  assert.ok(mainGroup);
  assert.equal(mainGroup.name, "gladcode2");
  assert.equal(mainGroup.isOverride, true);
  assert.deepEqual(mainGroup.files, [
    "/workspaces/gladcode2/compose.yaml",
    "/workspaces/gladcode2/compose.dev.yaml",
  ]);

  const testVariant = groups.find((g) => g.isVariant);
  assert.ok(testVariant);
  assert.equal(testVariant.name, "gladcode2 (test)");
  assert.deepEqual(testVariant.files, ["/workspaces/gladcode2/compose.test.yaml"]);
});

test("normalizeContainerInspect: a never-finished container reports no finish time", async () => {
  const { normalizeContainerInspect } = await import("../mods/docker-manager/docker-logic.js");
  const running = normalizeContainerInspect({
    Id: "abc",
    State: { Status: "running", Running: true, StartedAt: "2026-11-09T15:03:08Z", FinishedAt: "0001-01-01T00:00:00Z" },
  });
  assert.equal(running.finishedAt, "");

  const stopped = normalizeContainerInspect({
    Id: "abc",
    State: { Status: "exited", Running: false, StartedAt: "2026-11-09T15:03:08Z", FinishedAt: "2026-11-09T16:00:00Z" },
  });
  assert.equal(stopped.finishedAt, "2026-11-09T16:00:00Z");
});

test("resolveDockerContext: keeps a remote space's machine and folder", () => {
  const ctx = resolveDockerContext({
    spaces: [
      { id: "sp-local", active: false, machine: null, folder: "/Users/me/trocaaula", tabs: [{ id: "t-local", active: true }] },
      { id: "rpi5/sp-bot", active: true, machine: "rpi5", folder: "/home/whatsbot", tabs: [{ id: "t-bot", active: true }] },
    ],
    panes: [{ pane: "p1", tab: "t-local", cwd: "/Users/me/trocaaula" }],
    focused: { space: "rpi5/sp-bot", tab: "t-bot", pane: null, cwd: null },
  });
  assert.deepEqual(ctx, { cwd: "/home/whatsbot", on: "rpi5", machine: "rpi5" });
});

test("resolveDockerContext: falls back to a terminal cwd from the space's own tabs", () => {
  const ctx = resolveDockerContext({
    spaces: [
      { id: "sp-a", active: true, machine: "rpi5", folder: "", tabs: [{ id: "t1", active: false }, { id: "t2", active: true }] },
    ],
    panes: [
      { pane: "other", tab: "t-elsewhere", cwd: "/elsewhere" },
      { pane: "p1", tab: "t1", cwd: "/home/bg-tab" },
      { pane: "p2", tab: "t2", cwd: "/home/shown-tab" },
    ],
    focused: null,
  });
  assert.equal(ctx.cwd, "/home/shown-tab");
  assert.equal(ctx.on, "rpi5");
});

test("buildFileEditorTabProps: carries the SSH machine with the file path", () => {
  assert.deepEqual(
    buildFileEditorTabProps("/home/whatsbot/compose.yaml", {
      folder: "/home/whatsbot",
      on: "rpi5",
    }),
    { file: "/home/whatsbot/compose.yaml", folder: "/home/whatsbot", on: "rpi5" }
  );
});

test("buildFileEditorTabProps: keeps local tabs free of machine props", () => {
  assert.deepEqual(
    buildFileEditorTabProps("/Users/me/app/compose.yaml", { folder: "/Users/me/app", on: null }),
    { file: "/Users/me/app/compose.yaml", folder: "/Users/me/app" }
  );
});

test("buildFileEditorTabProps: keeps the machine when the folder is unknown", () => {
  assert.deepEqual(
    buildFileEditorTabProps("/srv/app/Dockerfile", { on: "rpi5" }),
    { file: "/srv/app/Dockerfile", on: "rpi5" }
  );
});

test("buildFileEditorTabProps: drops a folder that does not contain the file", () => {
  // file-editor treats `folder` as the root and would rewrite /srv/other/compose.yaml
  // into srv/other/compose.yaml under /srv/app, so the outside folder must not be sent.
  assert.deepEqual(
    buildFileEditorTabProps("/srv/other/compose.yaml", { folder: "/srv/app", on: "rpi5" }),
    { file: "/srv/other/compose.yaml", on: "rpi5" }
  );
});

/** A layout with file-editor's right-hand tab group, as the personal layout wires it. */
function layoutWithRightGroup({ groupHidden = false, stackHidden = false, host = true } = {}) {
  return {
    id: "root",
    type: "row",
    children: [
      {
        id: "agent-group",
        type: "column",
        children: [
          { id: "tabs", type: "block" },
          { id: "main", type: "block", content: { tab: "active" } },
        ],
      },
      {
        id: "right-tab-group",
        type: "column",
        hidden: groupHidden,
        children: [
          {
            id: "file-editor-group",
            type: "block",
            content: host ? { mod: "file-editor", props: { group: true } } : { mod: "file-editor" },
          },
          {
            id: "right-group-terminals",
            type: "stack",
            active: "right-group-terminals:2",
            hidden: stackHidden,
            children: [
              { id: "right-group-terminals:1", type: "block", content: { terminal: "t-logs" } },
              { id: "right-group-terminals:2", type: "block", content: { terminal: "t-shell" } },
            ],
          },
        ],
      },
    ],
  };
}

test("rightGroupHasFocus: a terminal block in the right group owns the keyboard", () => {
  assert.equal(
    rightGroupHasFocus({
      layout: layoutWithRightGroup(),
      focused: { space: "sp1", tab: "t-main", pane: null, terminal: "t-shell" },
    }),
    true
  );
  assert.equal(
    rightGroupHasFocus({
      layout: layoutWithRightGroup(),
      focused: { space: "sp1", tab: "t-main", pane: null, terminal: "t-logs" },
    }),
    true
  );
});

test("rightGroupHasFocus: the main strip and mod panes keep terminal actions in the main group", () => {
  const layout = layoutWithRightGroup();
  // A model pane (terminal or Docker panel) reports `pane`, even if its terminal
  // also appears in the stack.
  assert.equal(
    rightGroupHasFocus({ layout, focused: { pane: "p-main", terminal: "t-shell" } }),
    false
  );
  assert.equal(
    rightGroupHasFocus({ layout, focused: { pane: null, terminal: "t-elsewhere" } }),
    false
  );
  assert.equal(rightGroupHasFocus({ layout, focused: null }), false);
});

test("rightGroupHasFocus: a hidden group or stack cannot take new terminals", () => {
  const focused = { pane: null, terminal: "t-shell" };
  assert.equal(
    rightGroupHasFocus({ layout: layoutWithRightGroup({ groupHidden: true }), focused }),
    false
  );
  assert.equal(
    rightGroupHasFocus({ layout: layoutWithRightGroup({ stackHidden: true }), focused }),
    false
  );
});

test("rightGroupHasFocus: needs file-editor's grouped mode as the host", () => {
  const focused = { pane: null, terminal: "t-shell" };
  assert.equal(
    rightGroupHasFocus({ layout: layoutWithRightGroup({ host: false }), focused }),
    false
  );
  assert.equal(
    rightGroupHasFocus({
      layout: {
        id: "root",
        type: "row",
        children: [{ id: "main", type: "block", content: { tab: "active" } }],
      },
      focused,
    }),
    false
  );
});

test("needsEngineProbe trusts a ready engine on the same machine for ENGINE_PROBE_MS", () => {
  const base = { status: "ready", probedAt: 1_000, probedOn: null, on: null, now: 1_000 + ENGINE_PROBE_MS - 1 };
  assert.equal(needsEngineProbe(base), false);
  assert.equal(needsEngineProbe({ ...base, now: 1_000 + ENGINE_PROBE_MS }), true);
  assert.equal(needsEngineProbe({ ...base, force: true }), true);
  assert.equal(needsEngineProbe({ ...base, status: "unavailable" }), true);
  assert.equal(needsEngineProbe({ ...base, status: "probing" }), true);
  assert.equal(needsEngineProbe({ ...base, on: "rpi5" }), true);
  assert.equal(needsEngineProbe({ ...base, probedAt: 0, now: 5 }), true);
});

test("buildContainerTree: drops missing compose files so down/stop/rm fall back to -p <project>", () => {
  const containers = [
    {
      ID: "aaa111222333",
      Names: "deleted_proj-web-1",
      Image: "nginx:alpine",
      State: "running",
      Status: "Up 2 hours",
      Labels:
        "com.docker.compose.project=deleted_proj," +
        "com.docker.compose.service=web," +
        "com.docker.compose.container-number=1," +
        "com.docker.compose.project.working_dir=/tmp/deleted_proj," +
        "com.docker.compose.project.config_files=/tmp/deleted_proj/compose.yaml",
    },
  ];
  const composeLs = [
    {
      Name: "deleted_proj",
      Status: "running(1)",
      ConfigFiles: "/tmp/deleted_proj/compose.yaml",
    },
  ];

  const tree = buildContainerTree({
    containers,
    composeLs,
    missingPaths: new Set(["/tmp/deleted_proj/compose.yaml", "/tmp/deleted_proj"]),
  });

  const projects = tree.find((g) => g.id === "projects")?.items || [];
  assert.equal(projects.length, 1);
  const proj = projects[0];
  assert.equal(proj.name, "deleted_proj");
  assert.equal(proj.missingConfigFiles, true);
  assert.deepEqual(proj.configFiles, []);
  assert.deepEqual(proj.workingDirs, []);

  // Project menu disables file-dependent actions, keeps Down/Stop/Restart/Logs enabled
  const projMenu = Object.fromEntries(getProjectMenuItems(proj).map((item) => [item.id, item]));
  assert.equal(projMenu.up.enabled, false);
  assert.equal(projMenu.up.disabledReason, "compose file not found");
  assert.equal(projMenu.build.enabled, false);
  assert.equal(projMenu.pull.enabled, false);
  assert.equal(projMenu["open-compose"].enabled, false);
  assert.equal(projMenu["reveal-folder"].enabled, false);
  assert.equal(projMenu.down.enabled, true);
  assert.equal(projMenu["down-volumes"].enabled, true);
  assert.equal(projMenu.stop.enabled, true);
  assert.equal(projMenu.restart.enabled, true);
  assert.equal(projMenu.logs.enabled, true);

  // Down argv omits -f and --project-directory
  assert.deepEqual(
    buildComposeDownArgs({ project: proj.project, configFiles: proj.configFiles, workingDir: proj.workingDirs[0] || null }),
    ["compose", "-p", "deleted_proj", "down"]
  );
  assert.deepEqual(
    buildComposeDownArgs({ project: proj.project, configFiles: proj.configFiles, workingDir: proj.workingDirs[0] || null }, { volumes: true }),
    ["compose", "-p", "deleted_proj", "down", "-v"]
  );

  // Service menu also disables Up/Rebuild/Recreate and keeps Stop/Restart/Logs/Remove enabled
  const svcMenu = Object.fromEntries(getServiceMenuItems(proj.services[0], proj).map((item) => [item.id, item]));
  assert.equal(svcMenu.up.enabled, false);
  assert.equal(svcMenu.rebuild.enabled, false);
  assert.equal(svcMenu.recreate.enabled, false);
  assert.equal(svcMenu.stop.enabled, true);
  assert.equal(svcMenu.remove.enabled, true);
});

test("buildContainerTree: treats a multi-file compose stack as missing when any file is gone", () => {
  const containers = [
    {
      ID: "bbb111222333",
      Names: "overlay_proj-api-1",
      Image: "node:22",
      State: "exited",
      Status: "Exited (0) 1 hour ago",
      Labels:
        "com.docker.compose.project=overlay_proj," +
        "com.docker.compose.service=api," +
        "com.docker.compose.project.working_dir=/srv/overlay_proj," +
        "com.docker.compose.project.config_files=/srv/overlay_proj/compose.yaml,/srv/overlay_proj/compose.override.yaml",
    },
  ];
  const tree = buildContainerTree({
    containers,
    missingPaths: new Set(["/srv/overlay_proj/compose.override.yaml"]),
  });
  const proj = tree.find((g) => g.id === "projects").items[0];
  assert.equal(proj.missingConfigFiles, true);
  assert.deepEqual(proj.configFiles, []);
  // Folder still exists, so workingDirs keeps it for Reveal folder in Files
  assert.deepEqual(proj.workingDirs, ["/srv/overlay_proj"]);
});

test("isMissingComposeFileError: matches missing file/dir errors and ignores unrelated failures", () => {
  assert.equal(
    isMissingComposeFileError('compose file "/tmp/foo/compose.yaml" is invalid: open /tmp/foo/compose.yaml: no such file or directory'),
    true
  );
  assert.equal(isMissingComposeFileError("no configuration file provided: not found"), true);
  assert.equal(isMissingComposeFileError("failed to chdir to /tmp/gone: No such file or directory"), true);
  assert.equal(isMissingComposeFileError("stat /tmp/gone: does not exist"), true);
  assert.equal(isMissingComposeFileError("Error response from daemon: port is already allocated"), false);
  assert.equal(isMissingComposeFileError(""), false);
});

test("stripComposeFileArgs: removes -f and --project-directory for file-less subcommands only", () => {
  assert.deepEqual(
    stripComposeFileArgs([
      "compose",
      "-p",
      "myproj",
      "--project-directory",
      "/tmp/gone",
      "-f",
      "/tmp/gone/compose.yaml",
      "down",
      "-v",
    ]),
    ["compose", "-p", "myproj", "down", "-v"]
  );
  assert.deepEqual(
    stripComposeFileArgs(["compose", "-p", "myproj", "-f", "/a/compose.yaml", "-f", "/a/override.yaml", "rm", "-s", "-f", "web"]),
    ["compose", "-p", "myproj", "rm", "-s", "-f", "web"]
  );
  assert.deepEqual(
    stripComposeFileArgs(["compose", "-p", "myproj", "--project-directory=/tmp/gone", "--file=/tmp/gone/compose.yaml", "stop"]),
    ["compose", "-p", "myproj", "stop"]
  );
  // Up/build/pull require a compose file and must not be retried without -f
  assert.equal(
    stripComposeFileArgs(["compose", "-p", "myproj", "-f", "/tmp/gone/compose.yaml", "up", "-d"]),
    null
  );
  assert.equal(
    stripComposeFileArgs(["compose", "-p", "myproj", "-f", "/tmp/gone/compose.yaml", "build"]),
    null
  );
  // Already file-less: nothing to strip
  assert.equal(stripComposeFileArgs(["compose", "-p", "myproj", "down"]), null);
  assert.equal(stripComposeFileArgs(["rm", "-f", "abc123"]), null);
});

test("buildContainerRmArgs: supports volumes flag alongside force for down -v fallback", () => {
  assert.deepEqual(buildContainerRmArgs(["c1", "c2"], { force: true, volumes: true }), [
    "docker",
    "rm",
    "-f",
    "-v",
    "c1",
    "c2",
  ]);
  assert.deepEqual(buildContainerRmArgs("c1", { force: true }), ["docker", "rm", "-f", "c1"]);
});

test("buildContainerTree: marks a running compose project with no config_files label as missingConfigFiles", () => {
  const containers = [
    {
      ID: "cd2213af5c9d4c44980f2500aeeb3a95f405eb0b1c92fc13773a9fb61542fd10",
      Names: "gladcode3-api-dev",
      Image: "gladcode2-api:latest",
      State: "running",
      Status: "Up 20 hours",
      Labels: "com.docker.compose.project=gladcode2,com.docker.compose.service=api,com.docker.compose.version=5.8.1",
    },
  ];
  const tree = buildContainerTree({ containers, composeLs: [] });
  const proj = tree.find((g) => g.id === "projects").items[0];
  assert.equal(proj.name, "gladcode2");
  assert.equal(proj.missingConfigFiles, true);
  assert.deepEqual(proj.configFiles, []);
});

test("findRemainingContainerIds: identifies containers skipped by compose down", () => {
  const fullId = "cd2213af5c9d4c44980f2500aeeb3a95f405eb0b1c92fc13773a9fb61542fd10";
  const goneId = "1111111111111111111111111111111111111111111111111111111111111111";
  const psOutput = `${fullId}\n9999999999999999999999999999999999999999999999999999999999999999\n`;

  assert.deepEqual(findRemainingContainerIds([fullId, goneId], psOutput), [fullId]);
  assert.deepEqual(findRemainingContainerIds(["cd2213af5c9d"], psOutput), ["cd2213af5c9d"]);
  assert.deepEqual(findRemainingContainerIds([goneId], psOutput), []);
  assert.deepEqual(findRemainingContainerIds([fullId], ""), []);
});
