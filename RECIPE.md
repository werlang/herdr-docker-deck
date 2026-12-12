# Docker Manager

A native Docker & Compose deck for Herdr: inspect and operate Compose projects, individual services, Dockerfiles, standalone containers, images, volumes, networks, and system disk usage from a docked sidebar panel or full-size inspector tabs.

![Docker Manager](preview.png)

## What you see

- **Top bar button** (`tabs-ref`): a **Docker** toggle button last, after **Files** and **Changes**, that opens or hides the `docker` slot in the right-hand panel.
- **Panel toolbar** (`38px`, `t.chrome`): live Docker engine status dot + version, **This space / All** scope switcher, a refresh button whose icon spins while refreshing, and `⋯` hygiene menu.
- **Section strip** (`32px`): **Containers**, **Images**, **Volumes**, **Networks**, and **System**, plus an instant filter bar.
- **Containers tree**:
  - **Compose projects** with aggregate running count (`●4/4`), compose file basename, **"this space"** badge, and expandable service rows.
  - **Service rows** with a state dot, service name, and compact uptime/status text. Health detail, published ports, mounts and networks stay in the **Details** drawer, opened by clicking the row; long values wrap there instead of truncating.
  - **Orphaned services**: after a service is renamed or removed, Compose leaves the old container behind. The row is still visible (it is a real container) but carries an `orphan` badge and the project row counts it, with Logs/Start/Stop/Restart/Remove routed to the container instead of `docker compose`.
  - **Dockerfiles** discovered in the active workspace and their containers.
  - **Standalone** containers.
- **Inspector drawer**: a collapsible bottom pane (`220px`) displaying the selected service or container's project, image, container ID, health log, ports, mounts, networks, and compose files.
- **Inspector tab**: a full-pane Herdr tab with **Overview**, **Environment** (secrets masked by default), **Mounts**, **Network**, **Labels**, **Stats**, and **Raw JSON**.
- **File header actions** (`file-editor`): opening any `compose*.yaml` or `Dockerfile` adds **Up ▾** / **Build ▾** and **Show in Docker** controls to the editor toolbar.

## How it behaves

- Clicking a service or container selects it and updates the bottom **Inspector drawer**; double-clicking opens a dedicated **Inspector tab**.
- Right-clicking any row opens an in-panel context menu clamped to the panel bounds:
  - **Compose project**: `Up`, `Up (build)`, `Start`, `Stop`, `Restart`, `Pull`, `Build`, `Logs (all services)`, `Open compose file`, `Down`, `Down + remove volumes`.
  - **Service**: `Start`, `Stop`, `Restart`, `Up (this service)`, `Rebuild` (`up -d --build --force-recreate --no-deps`), `Recreate`, `Logs`, `Shell`, `Inspect`, `Open port in browser`, `Remove`.
  - **Dockerfile**: `Build image…`, `Build & run…`, `Rebuild & replace`, `Open Dockerfile`.
  - **Volume**: `Inspect`, `Browse` (read-only Alpine shell), `Size`, `Backup…` (`.tar.gz`), `Restore…`, `Clone…`, `Remove`.
  - **Image / Network**: `Inspect`, `Run` / `Disconnect`, `Prune`, `Remove`.
- Choosing **Logs** or **Shell** opens a Herdr terminal tab (`Alt`-click splits down) running `docker compose logs -f` or `docker exec -it <id> bash/sh`, reusing an existing terminal when already open in the space. For an orphaned service, Logs runs `docker logs -f <container>` because Compose returns `no such service`.
- Service rows missing from the resolved compose config are marked **orphan**; the project row shows the count. Removing one deletes its leftover containers (`docker rm -f`), not a Compose service.
- Destructive actions always confirm; data-destroying actions (`down -v`, volume remove/restore, `prune -a`) require typing the target name.

## Built from

- **Mod**: `mods/docker-manager/main.js`, `mods/docker-manager/docker-logic.js`, `mods/docker-manager/mod.json`.
- **Layout block**: `{ "id": "docker", "type": "block", "content": { "mod": "docker-manager" } }` inside `panel-body`.
- **Herdr APIs**: `exec("docker", ...)`, `spaces()`, `panes()`, `terminals()`, `focused()`, `layout()`, `run("terminal.open" | "tab.new" | "layout.select" | "layout.show")`, `pickFolder()`, `readTextFile()`, `watchFolder()`, `shared()`, `setShared()`, `notify()`, `theme()`.
- **External CLI**: `docker` and `docker compose` on the active space's machine (local or remote SSH).

## Watch out

- Always pass `--no-trunc` to `docker container ls --format '{{json .}}'` so long `com.docker.compose.project.config_files` labels are never truncated mid-path.
- `Labels` in `docker container ls` is a comma-separated string where `config_files` itself contains commas; split only on commas followed by `<key>=`.
- Pause the 3s status poll whenever the Docker panel is hidden in the `panel-body` stack so background spaces cost zero CPU/processes. An inspector tab polls only its Stats sub-view, never the full list/workspace sweep.
- Cache the workspace `find`/`stat` scan; re-run it only on cwd change, folder-watch event, or manual Refresh.
- Compose actions run from the project working directory, not the space root; otherwise `docker compose` can fall back to a default `compose.yaml`.
- Compare container-label paths and workspace-scan paths through resolved `realpath` aliases. A symlinked workspace root (`/Documents/Workspaces -> /workspaces`) otherwise splits one Compose project into a runtime row plus a duplicate discovered-only row and breaks **This space** containment.
- The inspector tab mounts its own dialog overlays (Run/Tag/Backup/Restore/Clone) and reloads its target after actions, so Stop turns into Start.
- Async actions post progress with `notify()`, so the active toast mod (`toast-edited`) renders them; the action never blocks the UI. Docker actions run in a hidden `hc` terminal (`hc run --bg --json --no-parent`), and the toast modal's action peeks that terminal with `terminal.peek`; `hc wait`/`hc read` collect the result and `hc rm` cleans up after a grace period.
- The inspector header uses the standard split-right/split-down icons; each opens Herdr's **New pane chooser** in a new pane of the same tab (terminal or any installed agent). Without `new-pane`, it opens a terminal. The header wraps so split/zoom/close stay reachable in narrow panes.
- Destructive confirm closures must receive the confirm button's `cx`; a zero-arg closure leaves `runAction` without a context and the action never starts.
- Single-volume **Compute Size** parses `docker system df -v --format json` and writes the result into `volumeSizes`.
- Right-click menu positions come from the panel root's bubbled `local_position`, divided by the window zoom and clamped/flipped inside the panel, like the file-editor fix.
- Images and Volumes use one sort icon with a menu (Name / Size / Created) plus an **In use first** toggle; the tree builders receive `sortBy` and `inUseFirst`.
- Every confirmation callback must use the confirm button's `cx`; a captured click context leaves the action stalled and the progress notification running forever.
- Overlay dialogs/menus must stop clicks with `cx.stop_propagation()` inside `on_mouse_down`; `MouseButtonEvent` has no `stop_propagation`, and calling it leaves the backdrop to close the dialog.
- Rows own right-click (`on_mouse_down("right")` + `cursor_context_menu()`); `uniform_list.on_item_secondary_click` does not reach them. Keep Images/Volumes/Networks as one scrollable row list under the subheader rather than a nested virtual list.
- Volume backup and restore mount the target volume into a disposable `alpine:3` container; warn before backing up a volume attached to a running database container and refuse restore while any running container mounts the target volume.

## Done when

- `herdr-app check mods/docker-manager` passes with zero errors.
- `docker run --rm -v "$PWD":/work -w /work node:22-alpine node --test test/*.test.js` passes all unit tests; `test/mod-safety.test.js` fails on a chained element method that is not in `gpui-kit.d.ts` (it cannot judge a call on a receiver it cannot type, so the studio check is still the authority).
- Running and stopped containers appear grouped under their Compose project and service, and uncreated services from workspace Compose files appear as `not created`.
- Renaming or removing a service does not leave an unlabelled stale row: leftover containers are marked **orphan**, and Logs/Start/Stop/Restart/Remove work against the container.
- Project and single-service lifecycle actions (`Up`, `Down`, `Start`, `Stop`, `Restart`, `Rebuild`, `Remove`) work from the right-click menu.
- **Logs** and **Shell** open working Herdr terminals for the chosen service or container.
- Images, volumes, and networks can be inspected and pruned, and volume backup/restore round-trips data cleanly.
- The inspector tab (`props.inspect`) resolves its target from `props()` on a timer, never from `render()`, and follows a Compose service across recreation.

## Not in this repository yet

The compose/Dockerfile header actions in `file-editor` still live in a sibling mod. `docs/INTEGRATION.md` specifies them; each integration is a separate change so every mod stays publishable alone. The **Docker** button in `tabs-ref` is implemented in `herdr-tab-actions` and appears last, after **Files** and **Changes**, when the layout has the `docker` block.

