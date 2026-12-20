import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  computeMonthlyAllCustomersSummary,
  generateMonthlySummaryCsv,
} from './src/domain/ledger.ts';
import type { Customer, Invoice, LedgerEvent, Payment } from './src/domain/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const STORE_ID = (process.env.STORE_ID || 'main-store').trim();

// Bootstrapped owner email configured strictly on the server (never first-visitor!).
// Falls back to the workspace creator email only when OWNER_EMAIL is unset.
const CONFIGURED_OWNER_EMAIL = (process.env.OWNER_EMAIL || 'rkargyi.rk57@gmail.com')
  .trim()
  .toLowerCase();

interface FirebasePublicConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  apiKey?: string;
  authDomain?: string;
}

function loadFirebaseConfig(): FirebasePublicConfig {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebasePublicConfig;
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return {};
    return raw;
  } catch {
    return {};
  }
}

const firebaseConfig = loadFirebaseConfig();
const firebaseConfigured = Boolean(
  firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId && firebaseConfig.apiKey
);

// --- Google x509 cert cache for IAM-free Firebase ID token verification ---
let certCache: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now + 60_000) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Google signing certificates');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  certCache = { certs, expiresAtMs: now + maxAgeSec * 1000 };
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  if (!firebaseConfig.projectId) {
    throw new Error('Firebase project is not configured');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token format');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = base64UrlDecode(sigB64);
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (payload.iss !== expectedIssuer) throw new Error('Invalid issuer');
  if (payload.aud !== firebaseConfig.projectId) throw new Error('Invalid audience');
  if (!payload.sub || payload.sub.length > 128) throw new Error('Invalid subject');
  if (!payload.exp || payload.exp <= nowSec) throw new Error('Token expired');
  if (!payload.iat || payload.iat > nowSec + 300) throw new Error('Token issued in future');
  if (!payload.email) throw new Error('Email missing in token');

  return {
    uid: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : payload.email,
  };
}

interface AuthedRequest extends Request {
  authUser?: VerifiedFirebaseUser;
  isConfiguredOwner?: boolean;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'ဝင်ရောက်ခွင့် အထောက်အထား မရှိပါ။ ကျေးဇူးပြု၍ Google ဖြင့် ဝင်ရောက်ပါ။' });
      return;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'ဝင်ရောက်ခွင့် အထောက်အထား မရှိပါ။' });
      return;
    }
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'အီးမေးလ် အတည်ပြုထားခြင်း မရှိသေးပါ။' });
      return;
    }
    req.authUser = user;
    req.isConfiguredOwner = Boolean(
      CONFIGURED_OWNER_EMAIL && user.email === CONFIGURED_OWNER_EMAIL
    );
    next();
  } catch {
    res.status(401).json({ error: 'လက်မှတ်မမှန်ကန်ပါ သို့မဟုတ် သက်တမ်းကုန်နေပါသည်။ ပြန်လည်ဝင်ရောက်ပါ။' });
  }
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Basic security headers (do not set X-Frame-Options because preview runs in an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      firebaseConfigured,
      projectId: firebaseConfigured ? firebaseConfig.projectId : null,
      storeId: STORE_ID,
      serverTimeMs: Date.now(),
    });
  });

  // Returns verified caller identity & whether they match the bootstrapped server owner email.
  // Never exposes the configured owner email to unauthorized callers.
  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    res.json({
      uid: user.uid,
      email: user.email,
      displayName: user.name,
      isConfiguredOwner: Boolean(req.isConfiguredOwner),
      storeId: STORE_ID,
      serverTimeMs: Date.now(),
    });
  });

  // Owner-only Excel UTF-8 BOM CSV export endpoint.
  // Rejects cashiers with 403!
  app.post('/api/reports/export-csv', requireAuth, (req: AuthedRequest, res) => {
    if (!req.isConfiguredOwner) {
      res.status(403).json({
        error: 'ဤစာရင်းထုတ်ယူခွင့်သည် ဆိုင်ပိုင်ရှင်အတွက်သာ ဖြစ်ပါသည်။',
      });
      return;
    }

    try {
      const body = req.body as {
        monthKey?: unknown;
        shopName?: unknown;
        debtOnly?: unknown;
        customers?: unknown;
        events?: unknown;
        invoices?: unknown;
        payments?: unknown;
      };

      const monthKey = typeof body.monthKey === 'string' && /^\d{4}-\d{2}$/.test(body.monthKey) ? body.monthKey : null;
      if (!monthKey) {
        res.status(400).json({ error: 'လရွေးချယ်မှု ပုံစံမမှန်ပါ။' });
        return;
      }

      const shopName = typeof body.shopName === 'string' ? body.shopName.slice(0, 120) : 'ဆိုင်စာရင်း';
      const debtOnly = body.debtOnly === true;
      const customers = Array.isArray(body.customers) ? (body.customers as Customer[]) : [];
      const events = Array.isArray(body.events) ? (body.events as LedgerEvent[]) : [];
      const invoices = Array.isArray(body.invoices) ? (body.invoices as Invoice[]) : [];
      const payments = Array.isArray(body.payments) ? (body.payments as Payment[]) : [];

      const summary = computeMonthlyAllCustomersSummary(
        customers,
        monthKey,
        events,
        invoices,
        payments,
        Date.now()
      );
      const csv = generateMonthlySummaryCsv(summary, shopName, debtOnly);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="saing-sayin-${monthKey}${debtOnly ? '-debt-only' : ''}.csv"`
      );
      res.send(csv);
    } catch {
      res.status(400).json({ error: 'CSV ထုတ်ယူရာတွင် အမှားဖြစ်ပေါ်နေပါသည်။' });
    }
  });

  // Return JSON 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API လမ်းကြောင်း မတွေ့ပါ။' });
  });

  return app;
}

async function startServer() {
  const app = createApp();

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ဆိုင်စာရင်း server running on http://localhost:${PORT}`);
  });
}

// Only start HTTP server when executed directly (not when imported in tests)
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
