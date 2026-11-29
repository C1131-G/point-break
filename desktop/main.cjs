"use strict";
const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  session,
  shell,
} = require("electron");
const { createReadStream, existsSync, stat } = require("node:fs");
const { readFile, writeFile } = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { checkGitHubRelease } = require("./update-check.cjs");

const BYTE_RANGE = /^bytes=(?<start>\d*)-(?<end>\d*)$/u;
const GITHUB_RELEASE_URL =
  /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/tag\/[\w.-]+$/u;

const squirrelEvent = process.argv.find((arg) => arg.startsWith("--squirrel-"));
if (process.platform === "win32") {
  app.setAppUserModelId(
    "com.squirrel.SSAITArcheryAnalysis.SSAITArcheryAnalysis"
  );
}
// First run is the normal app launch after installation, not a lifecycle hook.
if (squirrelEvent && squirrelEvent !== "--squirrel-firstrun") {
  if (
    [
      "--squirrel-install",
      "--squirrel-updated",
      "--squirrel-uninstall",
    ].includes(squirrelEvent)
  ) {
    const update = path.resolve(
      path.dirname(process.execPath),
      "..",
      "Update.exe"
    );
    const action =
      squirrelEvent === "--squirrel-uninstall"
        ? "--removeShortcut"
        : "--createShortcut";
    spawn(update, [action, path.basename(process.execPath)], {
      windowsHide: true,
    }).on("close", () => app.quit());
  } else {
    app.quit();
  }
} else {
  const mime = {
    ".css": "text/css; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".mp4": "video/mp4",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".tif": "image/tiff",
    ".webm": "video/webm",
    ".woff2": "font/woff2",
    ".zip": "application/zip",
  };
  const root = path.join(__dirname, "renderer");
  let server;
  let backendProcess;
  let backendStartError;
  let backendPort;
  let backendToken;
  let notifiedReleases = {};

  const readRange = (header, size) => {
    const groups = header?.match(BYTE_RANGE)?.groups;
    if (!groups) {
      return { start: 0, end: size - 1, partial: false };
    }
    const start = groups.start
      ? Number(groups.start)
      : Math.max(0, size - Number(groups.end));
    const end =
      groups.start && groups.end
        ? Math.min(size - 1, Number(groups.end))
        : size - 1;
    return { start, end, partial: true };
  };

  const sendFile = (request, response, file) => {
    stat(file, (fileError, fileInfo) => {
      if (fileError || !fileInfo.isFile()) {
        response.writeHead(404).end();
        return;
      }
      const headers = {
        "Accept-Ranges": "bytes",
        "Content-Type":
          mime[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self' data:",
      };
      const { start, end, partial } = readRange(
        request.headers.range,
        fileInfo.size
      );
      if (start > end || !Number.isFinite(start) || !Number.isFinite(end)) {
        response
          .writeHead(416, { "Content-Range": `bytes */${fileInfo.size}` })
          .end();
        return;
      }
      if (partial) {
        headers["Content-Range"] = `bytes ${start}-${end}/${fileInfo.size}`;
      }
      headers["Content-Length"] = end - start + 1;
      response.writeHead(partial ? 206 : 200, headers);
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      createReadStream(file, { start, end }).pipe(response);
    });
  };

  const serve = (request, response) => {
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(request.url, "http://127.0.0.1").pathname
      );
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (pathname.startsWith("/api/")) {
      const upstream = http.request(
        {
          hostname: "127.0.0.1",
          port: backendPort,
          path: request.url,
          method: request.method,
          headers: {
            ...request.headers,
            host: `127.0.0.1:${backendPort}`,
            "x-archery-token": backendToken,
          },
        },
        (backendResponse) => {
          response.writeHead(
            backendResponse.statusCode ?? 502,
            backendResponse.headers
          );
          backendResponse.pipe(response);
        }
      );
      upstream.on("error", () => {
        if (response.headersSent) {
          response.destroy();
        } else {
          response.writeHead(502).end("Analysis backend unavailable");
        }
      });
      request.pipe(upstream);
      return;
    }
    const candidate = path.resolve(root, `.${pathname}`);
    if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end();
      return;
    }
    stat(candidate, (error, info) => {
      const file =
        !error && info.isFile() ? candidate : path.join(root, "_shell.html");
      if (
        file !== candidate &&
        !request.headers.accept?.includes("text/html")
      ) {
        response.writeHead(404).end();
        return;
      }
      sendFile(request, response, file);
    });
  };

  const startBackend = async () => {
    const packaged = path.join(
      __dirname,
      "engine",
      "archery-backend",
      "archery-backend.exe"
    );
    const source = path.resolve(__dirname, "..", "backend");
    const executable = app.isPackaged
      ? packaged
      : path.join(source, ".venv", "Scripts", "python.exe");
    if (!existsSync(executable)) {
      throw new Error(`Analysis backend is missing: ${executable}`);
    }
    const args = app.isPackaged ? [] : [path.join(source, "run_server.py")];
    backendToken = randomBytes(24).toString("hex");
    if (process.env.ARCHERY_DEV_URL) {
      backendPort = 8001;
    } else {
      const probe = http.createServer();
      await new Promise((resolve, reject) => {
        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", resolve);
      });
      backendPort = probe.address().port;
      await new Promise((resolve) => probe.close(resolve));
    }
    backendProcess = spawn(executable, args, {
      cwd: app.isPackaged ? path.dirname(packaged) : source,
      windowsHide: true,
      stdio: "ignore",
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8:replace",
        ARCHERY_BACKEND_PORT: String(backendPort),
        ARCHERY_API_TOKEN: app.isPackaged ? backendToken : "",
        ARCHERY_DATA_DIR: path.join(app.getPath("userData"), "analyses"),
      },
    });
    backendProcess.on("error", (error) => {
      backendStartError = error;
    });
    for (let attempt = 0; attempt < 300; attempt += 1) {
      if (backendStartError) {
        throw backendStartError;
      }
      if (
        backendProcess.exitCode !== null ||
        backendProcess.signalCode !== null
      ) {
        throw new Error("The Python analysis backend stopped during startup.");
      }
      try {
        const response = await fetch(
          `http://127.0.0.1:${backendPort}/api/config`,
          {
            headers: { "x-archery-token": backendToken },
          }
        );
        if (response.ok) {
          return;
        }
      } catch {
        // The backend is still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error("The Python analysis backend did not become ready.");
  };

  app
    .whenReady()
    .then(async () => {
      await startBackend();
      const notificationStatePath = path.join(
        app.getPath("userData"),
        "notified-releases.json"
      );
      try {
        const saved = JSON.parse(
          await readFile(notificationStatePath, "utf-8")
        );
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
          notifiedReleases = saved;
        }
      } catch {
        // The first run has no notification state yet.
      }
      ipcMain.handle("archery:get-version", () => app.getVersion());
      ipcMain.handle(
        "archery:check-for-updates",
        async (_event, repository, notify) => {
          const result = await checkGitHubRelease({
            repository,
            currentVersion: app.getVersion(),
          });
          if (
            notify === true &&
            result.updateAvailable &&
            notifiedReleases[result.repository.toLowerCase()] !==
              result.latestVersion &&
            Notification.isSupported()
          ) {
            new Notification({
              title: "SSAIT Archery Analysis update available",
              body: `Version ${result.latestVersion} is available on GitHub.`,
            }).show();
            notifiedReleases[result.repository.toLowerCase()] =
              result.latestVersion;
            try {
              await writeFile(
                notificationStatePath,
                JSON.stringify(notifiedReleases)
              );
            } catch {
              // An in-app update notice remains available if storage is unavailable.
            }
          }
          return result;
        }
      );
      let url = process.env.ARCHERY_DEV_URL;
      if (!url) {
        server = http.createServer(serve);
        await new Promise((resolve, reject) => {
          server.once("error", reject);
          server.listen(0, "127.0.0.1", resolve);
        });
        url = `http://127.0.0.1:${server.address().port}`;
      }

      const window = new BrowserWindow({
        width: 1440,
        height: 940,
        minWidth: 900,
        minHeight: 640,
        title: "SSAIT Archery Analysis",
        icon: path.join(__dirname, "icon.ico"),
        backgroundColor: "#f8fafc",
        webPreferences: {
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          preload: path.join(__dirname, "preload.cjs"),
        },
      });
      const allowedOrigin = new URL(url).origin;
      window.webContents.on("will-navigate", (event, destination) => {
        if (new URL(destination).origin !== allowedOrigin) {
          event.preventDefault();
        }
      });
      window.webContents.setWindowOpenHandler(({ url: destination }) => {
        if (GITHUB_RELEASE_URL.test(destination)) {
          void shell.openExternal(destination);
        }
        return { action: "deny" };
      });
      session.defaultSession.on("will-download", (_event, item) => {
        item.setSaveDialogOptions({
          defaultPath: item.getFilename(),
          title: "Save Archery result",
        });
      });
      await window.loadURL(url);
      if (process.env.ARCHERY_DEV_URL) {
        window.webContents.openDevTools({ mode: "detach" });
      }
    })
    .catch((error) => {
      dialog.showErrorBox("Archery backend could not start", error.message);
      app.quit();
    });

  app.on("window-all-closed", () => {
    backendProcess?.kill();
    server?.close();
    app.quit();
  });
}
