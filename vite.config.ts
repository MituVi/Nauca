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

function naucaSharePlugin(): Plugin {
  const sharedSets = new Map<string, string>();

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
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), naucaSharePlugin()],
  server: {
    host: true,
  },
});
