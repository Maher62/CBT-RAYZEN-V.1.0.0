import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  closeDatabase,
  getDatabase,
  verifyDatabaseIntegrity,
  verifyPostMigrationIntegrity
} from './server/db/connection.js';
import { getExpectedLatestMigrationVersion, runMigrations } from './server/db/migrations.js';
import { runSeeders } from './server/db/seeder.js';
import { apiRouter } from './server/routes/api.js';
import { startScheduledBackups, ScheduledBackupHandle } from './server/services/backupService.js';
import { isHttpsRequest, resolveFramingSecurityPolicy } from './server/services/rateLimitUtils.js';
import { PRODUCT_IDENTITY } from './shared/productIdentity.js';

if (process.argv.includes('--prod') && !process.env.NODE_ENV) {
  process.env.NODE_ENV = 'production';
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface RunningTkaServer {
  app: express.Express;
  httpServer: http.Server;
  port: number;
  host: string;
  shutdown: (signal: string, exitProcess?: boolean) => Promise<number>;
}

export async function startServer(options?: {
  port?: number;
  host?: string;
  skipVite?: boolean;
  attachProcessSignals?: boolean;
  nodeEnv?: string;
  appUrl?: string;
  cspFrameAncestors?: string;
}): Promise<RunningTkaServer> {
  const startTimeMs = Date.now();
  console.log(`[${PRODUCT_IDENTITY.productReleaseLabel} — ${PRODUCT_IDENTITY.brandName}] Memulai urutan startup terproteksi...`);

  // -------------------------------------------------------------------------
  // STEP 1: Inisialisasi konfigurasi database (WAL + FK ON + synchronous=FULL)
  // -------------------------------------------------------------------------
  const db = getDatabase();

  // -------------------------------------------------------------------------
  // STEP 2: Pemeriksaan integritas & recovery WAL pra-migrasi
  //         Jika database rusak / pelanggaran FK -> hentikan startup!
  //         JANGAN jalankan migrasi, JANGAN jalankan Seeder, JANGAN reset DB.
  // -------------------------------------------------------------------------
  const preCheck = verifyDatabaseIntegrity(db);
  console.log(
    `[Startup 2/7] Integritas DB terverifikasi (journal=${preCheck.journalMode}, sync=${preCheck.synchronousMode}/${preCheck.synchronousLevel}, fk=ON, quick_check=ok).`
  );

  // -------------------------------------------------------------------------
  // STEP 3: Jalankan migrasi yang aman dan idempotent
  // -------------------------------------------------------------------------
  runMigrations(db);

  // -------------------------------------------------------------------------
  // STEP 4: Validasi hasil migrasi & integritas pasca-migrasi
  // -------------------------------------------------------------------------
  const expectedMinVersion = getExpectedLatestMigrationVersion();
  const postCheck = verifyPostMigrationIntegrity(db, expectedMinVersion);
  console.log(
    `[Startup 4/7] Migrasi tervalidasi (schema v${postCheck.currentMigrationVersion}/${expectedMinVersion}, quick_check=ok, fk_violations=0).`
  );

  // -------------------------------------------------------------------------
  // STEP 5: Jalankan Seeder yang sudah diperbaiki (tanpa asumsi ID hardcoded)
  // -------------------------------------------------------------------------
  runSeeders(db);

  // -------------------------------------------------------------------------
  // STEP 6: Inisialisasi Express services, security headers, Vite & scheduler
  // -------------------------------------------------------------------------
  let isShuttingDown = false;
  let activeRequests = 0;

  const app = express();
  app.disable('x-powered-by');
  const trustProxyConfig = process.env.TRUST_PROXY?.trim();
  app.set('trust proxy', trustProxyConfig ? trustProxyConfig : 'loopback');

  // Reject new HTTP requests cleanly once graceful shutdown has begun
  app.use((req, res, next) => {
    if (isShuttingDown) {
      res.setHeader('Connection', 'close');
      res.status(503).json({
        error: 'Server sedang dalam proses penutupan aman (graceful shutdown). Silakan coba sesaat lagi.'
      });
      return;
    }

    activeRequests++;
    let decremented = false;
    const done = () => {
      if (!decremented) {
        decremented = true;
        activeRequests = Math.max(0, activeRequests - 1);
      }
    };
    res.on('finish', done);
    res.on('close', done);
    next();
  });

  const framingPolicy = resolveFramingSecurityPolicy({
    nodeEnv: options?.nodeEnv ?? process.env.NODE_ENV,
    appUrl: options?.appUrl ?? process.env.APP_URL,
    cspFrameAncestors: options?.cspFrameAncestors ?? process.env.CSP_FRAME_ANCESTORS
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (framingPolicy.xFrameOptionsHeader) {
      res.setHeader('X-Frame-Options', framingPolicy.xFrameOptionsHeader);
    }
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy', framingPolicy.cspHeader);
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Ensure public uploads directories (logo & favicon ONLY) and private e-learning storage exist
  const uploadsDir = path.resolve(__dirname, 'uploads');
  const logoDir = path.resolve(uploadsDir, 'logo');
  const faviconDir = path.resolve(uploadsDir, 'favicon');
  const privateElearningDir = path.resolve(__dirname, 'data', 'elearning_files');
  for (const dir of [logoDir, faviconDir, privateElearningDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  // Never execute scripts inside uploaded SVG/image files
  app.use('/uploads', (req, res, next) => {
    if (req.path.toLowerCase().endsWith('.svg')) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  }, express.static(uploadsDir, { maxAge: '1h' }));

  // Reliable /favicon.ico and /favicon.svg handlers across dev & production
  const serveConfiguredOrDefaultFavicon = (_req: express.Request, res: express.Response) => {
    try {
      const row = db
        .prepare('SELECT favicon_url, favicon_mime FROM school_settings WHERE id = 1')
        .get() as { favicon_url?: string; favicon_mime?: string } | undefined;
      const favUrl = row?.favicon_url || '/favicon.svg';
      if (favUrl.startsWith('/uploads/favicon/')) {
        const safeName = path.basename(favUrl);
        const customPath = path.join(faviconDir, safeName);
        if (fs.existsSync(customPath)) {
          if (safeName.toLowerCase().endsWith('.svg')) {
            res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
            res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
          } else if (row?.favicon_mime) {
            res.setHeader('Content-Type', row.favicon_mime);
          }
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(customPath);
          return;
        }
      }
    } catch {
      // fall back to static default below
    }
    const defaultSvg = path.resolve(__dirname, 'public', 'favicon.svg');
    if (fs.existsSync(defaultSvg)) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.sendFile(defaultSvg);
      return;
    }
    res.status(204).end();
  };
  app.get('/favicon.ico', serveConfiguredOrDefaultFavicon);
  app.get('/favicon.svg', (_req, res) => {
    const defaultSvg = path.resolve(__dirname, 'public', 'favicon.svg');
    if (fs.existsSync(defaultSvg)) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.sendFile(defaultSvg);
      return;
    }
    res.status(404).end();
  });

  // Lightweight health endpoint (useful for probes & graceful shutdown verification)
  app.get('/api/health', (_req, res) => {
    res.json({
      status: isShuttingDown ? 'shutting_down' : 'ok',
      product: PRODUCT_IDENTITY.productName,
      productVersion: PRODUCT_IDENTITY.productVersion,
      brand: PRODUCT_IDENTITY.brandName,
      internalVersion: PRODUCT_IDENTITY.internalVersion,
      schemaVersion: postCheck.currentMigrationVersion,
      uptimeSeconds: Math.floor(process.uptime())
    });
  });

  // Mount API endpoints & explicit 404 JSON fallback for unknown /api paths
  app.use('/api', apiRouter);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan' });
  });

  // Mount Vite SPA (dev) or Static Dist (prod)
  let viteServer: { close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else if (!options?.skipVite) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    viteServer = vite;
    app.use(vite.middlewares);
  }

  // Optional periodic WAL-safe SQLite snapshot backup scheduler (off unless configured)
  const backupScheduler: ScheduledBackupHandle = startScheduledBackups();

  // -------------------------------------------------------------------------
  // STEP 7: Mulai menerima koneksi HTTP & simpan referensi HTTP server
  // -------------------------------------------------------------------------
  const PORT = options?.port !== undefined ? options.port : process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  const HOST = options?.host || '0.0.0.0';

  const httpServer = await new Promise<http.Server>((resolve, reject) => {
    const srv = app.listen(PORT, HOST, () => {
      const addr = srv.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
      console.log(
        `[${PRODUCT_IDENTITY.productReleaseLabel}] Server ready on http://${HOST}:${boundPort} (${Date.now() - startTimeMs} ms)`
      );
      resolve(srv);
    });
    srv.once('error', reject);
  });

  const boundAddr = httpServer.address();
  const actualPort = typeof boundAddr === 'object' && boundAddr ? boundAddr.port : PORT;

  // Windows TTY Ctrl+C helper (only on win32 interactive terminal)
  let winReadline: readline.Interface | null = null;

  // Idempotent Graceful Shutdown Coordinator
  let shutdownPromise: Promise<number> | null = null;

  const shutdown = (signal: string, exitProcess: boolean = true): Promise<number> => {
    if (shutdownPromise) {
      console.log(`[Shutdown] Sinyal ${signal} diterima, namun proses shutdown sudah berjalan (diabaikan).`);
      return shutdownPromise;
    }

    isShuttingDown = true;
    const shutdownTimeoutMs = Math.max(
      1000,
      parseInt(process.env.SHUTDOWN_TIMEOUT_MS || String(DEFAULT_SHUTDOWN_TIMEOUT_MS), 10) ||
        DEFAULT_SHUTDOWN_TIMEOUT_MS
    );

    console.log(
      `[Shutdown] Menerima sinyal ${signal}. Menghentikan koneksi baru dan menunggu ${activeRequests} request aktif selesai (batas ${shutdownTimeoutMs} ms)...`
    );

    shutdownPromise = (async (): Promise<number> => {
      let exitCode = 0;
      let forcedTimer: NodeJS.Timeout | null = null;

      // Fallback hard timeout if HTTP connections or Vite hang indefinitely
      const timeoutPromise = new Promise<'TIMEOUT'>((resolve) => {
        forcedTimer = setTimeout(() => {
          resolve('TIMEOUT');
        }, shutdownTimeoutMs);
        if (typeof forcedTimer.unref === 'function') {
          forcedTimer.unref();
        }
      });

      try {
        // 1. Stop scheduled backup timer & Windows readline interface immediately
        backupScheduler.stop();
        if (winReadline) {
          winReadline.close();
          winReadline = null;
        }

        // 2. Stop accepting new TCP connections & close idle keep-alive sockets while letting active requests drain
        const closeHttpPromise = new Promise<'CLOSED'>((resolve) => {
          httpServer.close((err) => {
            if (err && (err as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') {
              console.warn('[Shutdown] Peringatan saat menutup HTTP server:', err.message);
            }
            resolve('CLOSED');
          });
          if (typeof httpServer.closeIdleConnections === 'function') {
            httpServer.closeIdleConnections();
          }
        });

        const httpOutcome = await Promise.race([closeHttpPromise, timeoutPromise]);
        if (httpOutcome === 'TIMEOUT') {
          exitCode = 1;
          console.error(
            `[Shutdown] Batas waktu ${shutdownTimeoutMs} ms tercapai dengan ${activeRequests} request aktif tersisa. Memutus koneksi tersisa...`
          );
          if (typeof httpServer.closeAllConnections === 'function') {
            httpServer.closeAllConnections();
          }
        } else {
          console.log('[Shutdown] Seluruh request HTTP aktif selesai dan server HTTP ditutup bersih.');
        }

        // 3. Close Vite dev server if active
        if (viteServer) {
          try {
            await Promise.race([viteServer.close(), new Promise((r) => setTimeout(r, 3000))]);
            console.log('[Shutdown] Vite dev server ditutup.');
          } catch (viteErr) {
            console.warn('[Shutdown] Peringatan saat menutup Vite:', viteErr);
          } finally {
            viteServer = null;
          }
        }

        // 4. Safe WAL checkpoint & close SQLite connection AFTER all HTTP traffic & timers are stopped
        const cpResult = closeDatabase({ checkpoint: true });
        if (cpResult && !cpResult.skipped) {
          console.log(
            `[Shutdown] SQLite WAL checkpoint (${cpResult.mode}: busy=${cpResult.busy}, log=${cpResult.log}, checkpointed=${cpResult.checkpointed}) & database ditutup aman.`
          );
        } else {
          console.log('[Shutdown] Koneksi database SQLite ditutup aman.');
        }
      } catch (err) {
        exitCode = 1;
        console.error('[Shutdown] Terjadi kesalahan saat graceful shutdown:', err);
        try {
          closeDatabase({ checkpoint: false });
        } catch {
          // Last-resort close failed; nothing further possible
        }
      } finally {
        if (forcedTimer) {
          clearTimeout(forcedTimer);
        }
      }

      console.log(`[Shutdown] Selesai (exit code ${exitCode}).`);
      if (exitProcess) {
        process.exit(exitCode);
      }
      return exitCode;
    })();

    return shutdownPromise;
  };

  if (options?.attachProcessSignals !== false) {
    process.on('SIGINT', () => {
      void shutdown('SIGINT', true);
    });
    process.on('SIGTERM', () => {
      void shutdown('SIGTERM', true);
    });
    if (process.platform === 'win32') {
      process.on('SIGBREAK', () => {
        void shutdown('SIGBREAK', true);
      });
      if (process.stdin && process.stdin.isTTY) {
        winReadline = readline.createInterface({
          input: process.stdin,
          output: process.stdout
        });
        winReadline.on('SIGINT', () => {
          void shutdown('SIGINT (Windows Ctrl+C)', true);
        });
      }
    }
  }

  return {
    app,
    httpServer,
    port: actualPort,
    host: HOST,
    shutdown
  };
}

// Auto-start only when server.ts is executed directly (safe for programmatic test imports)
const isDirectEntrypoint =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectEntrypoint) {
  startServer().catch((err) => {
    console.error('[Server] Fatal startup error:', err instanceof Error ? err.message : err);
    try {
      closeDatabase({ checkpoint: false });
    } catch {
      // ignore if DB was never opened
    }
    process.exit(1);
  });
}
