import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import http from 'node:http';
import dotenv from 'dotenv';
dotenv.config();

import authRoutes from './routes/auth.routes';
import usersRoutes from './routes/users.routes';
import ticketsRoutes from './routes/tickets.routes';
import configRoutes from './routes/config.routes';
import projectsRoutes from './routes/projects.routes';
import tasksRoutes from './routes/tasks.routes';
import requestsRoutes from './routes/requests.routes';
import dashboardRoutes from './routes/dashboard.routes';
import reportsRoutes from './routes/reports.routes';
import chatRoutes from './routes/chat.routes';
import callsRoutes from './routes/calls.routes';
import knowledgeRoutes from './routes/knowledge.routes';
import meetingsRoutes from './routes/meetings.routes';
import mailRoutes from './routes/mail.routes';
import installRoutes from './routes/install.routes';
import billingRoutes from './routes/billing.routes';
import { startMailQueue } from './lib/mailQueue';
import miscRoutes from './routes/misc.routes';
import { requestContext, requireAuth } from './lib/auth';
import { companyTier } from './lib/entitlements';
import { HttpError } from './lib/http';
import { startReminders } from './lib/reminders';
import { attachCalls } from './lib/callSocket';

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  console.error('Refusing to start: set JWT_SECRET to a random string of at least 32 characters.'); process.exit(1);
}

const app = express();
app.use(helmet());
const allowedOrigins = [
  "https://barid-in-frontend.onrender.com",
  ...((process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:3100").split(",").map(s=>s.trim()).filter(Boolean)),
];

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
// The Razorpay webhook signature is computed over the exact raw bytes, so keep them for that one route.
app.use(express.json({ limit: '1mb', verify: (req: any, _res, buf) => { if (req.originalUrl?.startsWith('/api/v1/billing/webhook')) req.rawBody = buf; } }));
app.use(morgan('tiny'));
app.set('trust proxy', 1);
app.use(requestContext);

// Basic per-IP rate limit (in-memory — use a shared store if you run several API instances)
const hits = new Map<string, { count: number; reset: number }>();
app.use((req, res, next) => {
  const key = req.ip || 'unknown'; const now = Date.now(); const e = hits.get(key);
  if (!e || now > e.reset) hits.set(key, { count: 1, reset: now + 60_000 });
  else if (++e.count > 600) return res.status(429).json({ error: 'Too many requests' });
  next();
});

// One hosted database and subscription per company. Protect business APIs at the server,
// not just the paywall in React. Keep authentication and billing open after expiry.
app.use('/api/v1', (req, res, next) => {
  if (/^\/(health|auth(?:\/|$)|install(?:\/|$)|billing(?:\/|$))/.test(req.path) ||
      /^\/users\/me(?:\/password)?\/?$/.test(req.path)) return next();
  return requireAuth(req, res, () => {
    companyTier(req.user!.company_id).then(s => {
      if (s.state === 'expired') return res.status(402).json({ error: 'Your trial or subscription has expired. Renew from Payments to continue.' });
      next();
    }).catch(next);
  });
});

app.get('/api/v1/health', (_req, res) => res.json({ ok: true, service: 'Barid-IN API' }));
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/install', installRoutes);
app.use('/api/v1/users', usersRoutes);
app.use('/api/v1/tickets', ticketsRoutes);
app.use('/api/v1/config', configRoutes);
app.use('/api/v1/projects', projectsRoutes);
app.use('/api/v1/tasks', tasksRoutes);
app.use('/api/v1/requests', requestsRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/reports', reportsRoutes);
app.use('/api/v1/chat', chatRoutes);
app.use('/api/v1/calls', callsRoutes);
app.use('/api/v1/knowledge', knowledgeRoutes);
app.use('/api/v1/meetings', meetingsRoutes);
app.use('/api/v1/mail', mailRoutes);
app.use('/api/v1/billing', billingRoutes);
app.use('/api/v1', miscRoutes);   // /notifications /audit-logs /search
app.use((_req, res) => res.status(404).json({ success: false, statusCode: 404, message: '404 - page not found ERROR', error: '404 - page not found ERROR' }));

// Central error handler — never leaks stack traces
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ success: false, statusCode: err.status, message: err.status===404?'404 - page not found ERROR':err.message, error: err.message });
  if (err?.name === 'MulterError') return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Attachment exceeds the allowed file size' : err.message });
  if (err?.message === 'This file type is not allowed') return res.status(400).json({ error: err.message });
  if (err?.code === '22P02') return res.status(400).json({ error: 'Invalid identifier or value' });
  console.error(err); res.status(500).json({ error: 'Something went wrong on the server' });
});

const port = Number(process.env.PORT || 4000);
const server = http.createServer(app);
const calls = attachCalls(server, allowedOrigins);   // Socket.IO signalling for internal audio / video calls (same JWT auth, path /api/v1/realtime)
server.listen(port, () => { console.log(`Barid-IN API listening on port ${port}`); startReminders(); startMailQueue(); });

// Graceful shutdown: close open calls (so call history is accurate) before the process exits.
let stopping = false;
const stop = async () => { if (stopping) return; stopping = true; setTimeout(() => process.exit(0), 5000).unref(); try { await calls.close(); } catch (e) { console.error(e); } server.close(() => process.exit(0)); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
