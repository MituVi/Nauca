import os from 'node:os';
import type { Plugin, ViteDevServer } from 'vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function getLanIpv4(): string | null {
  const nets = os.networkInterfaces();
  const candidates: string[] = [];

  for (const ifaceList of Object.values(nets)) {
    if (!ifaceList) continue;
    for (const net of ifaceList) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push(net.address);
      }
    }
  }

  // Prefer common home/office Wi-Fi subnets
  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ??
    candidates.find((ip) => ip.startsWith('10.')) ??
    candidates[0] ??
    null
  );
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

interface SyncRoom {
  hostBundle: unknown;
  guestBundle: unknown | null;
  createdAt: number;
}

function naucaSharePlugin(): Plugin {
  const sharedSets = new Map<string, string>();
  const syncRooms = new Map<string, SyncRoom>();

  const pruneSyncRooms = () => {
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const [k, v] of syncRooms.entries()) {
      if (v.createdAt < cutoff) syncRooms.delete(k);
    }
  };

  const attachMiddleware = (server: ViteDevServer) => {
    server.middlewares.use('/api/network-info', (req, res) => {
      const ip = getLanIpv4();
      const hostHeader = req.headers.host || 'localhost:5173';
      const port = hostHeader.includes(':') ? hostHeader.split(':')[1] : '5173';
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ip,
          port,
          origin: ip ? `http://${ip}:${port}` : null,
        })
      );
    });

    server.middlewares.use('/api/p2p', (req, res, next) => {
      pruneSyncRooms();
      const cleanPath = (req.url || '').split('?')[0].replace(/^\/+/, '');

      if (req.method === 'POST' && !cleanPath) {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 20_000_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed || !parsed.bundle) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing sync bundle' }));
              return;
            }
            let code = generateRoomCode();
            while (syncRooms.has(code)) code = generateRoomCode();
            syncRooms.set(code, {
              hostBundle: parsed.bundle,
              guestBundle: null,
              createdAt: Date.now(),
            });
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ code }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid JSON' }));
          }
        });
        return;
      }

      if (req.method === 'POST' && cleanPath.endsWith('/join')) {
        const code = cleanPath.slice(0, -'/join'.length).toUpperCase();
        const room = syncRooms.get(code);
        if (!room) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Sync room not found or expired' }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 20_000_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed || !parsed.bundle) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing sync bundle' }));
              return;
            }
            room.guestBundle = parsed.bundle;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ bundle: room.hostBundle }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid JSON' }));
          }
        });
        return;
      }

      if (req.method === 'GET' && cleanPath) {
        const code = cleanPath.toUpperCase();
        const room = syncRooms.get(code);
        if (!room) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Sync room not found or expired' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        if (!room.guestBundle) {
          res.end(JSON.stringify({ status: 'waiting' }));
        } else {
          const guestBundle = room.guestBundle;
          syncRooms.delete(code);
          res.end(JSON.stringify({ status: 'paired', bundle: guestBundle }));
        }
        return;
      }

      if (req.method === 'DELETE' && cleanPath) {
        syncRooms.delete(cleanPath.toUpperCase());
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      next();
    });

    server.middlewares.use('/api/share', (req, res, next) => {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
          if (body.length > 5_000_000) {
            req.destroy();
          }
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (!parsed || !parsed.set) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Missing set payload' }));
              return;
            }
            const id = Math.random().toString(36).slice(2, 8);
            sharedSets.set(id, JSON.stringify(parsed.set));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ id }));
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Invalid JSON' }));
          }
        });
        return;
      }

      if (req.method === 'GET') {
        const cleanPath = (req.url || '').split('?')[0].replace(/^\/+/, '');
        if (!cleanPath) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Not found' }));
          return;
        }
        const raw = sharedSets.get(cleanPath);
        if (!raw) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: 'Share not found or expired' }));
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(raw);
        return;
      }

      next();
    });
  };

  return {
    name: 'nauca-wifi-share',
    configureServer(server) {
      attachMiddleware(server);
    },
    configurePreviewServer(server) {
      attachMiddleware(server as unknown as ViteDevServer);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), naucaSharePlugin()],
  server: {
    host: true,
  },
});
