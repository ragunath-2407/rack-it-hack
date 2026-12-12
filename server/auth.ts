import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : EPHEMERAL_SECRET;
}

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  role: string;
  organization: string;
  warning_threshold: number;
  critical_threshold: number;
  email_notifications: boolean;
  in_app_notifications: boolean;
  is_demo: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function createSessionToken(userId: number, email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      email,
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): { sub: number; email: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub: number;
      email: string;
      exp: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return { sub: parsed.sub, email: parsed.email };
  } catch {
    return null;
  }
}

export function getUserById(id: number): AuthUser | null {
  const row = db
    .prepare(
      `SELECT id, full_name, email, role, organization, warning_threshold, critical_threshold,
              email_notifications, in_app_notifications, is_demo
       FROM users WHERE id = ?`
    )
    .get(id) as
    | {
        id: number;
        full_name: string;
        email: string;
        role: string;
        organization: string;
        warning_threshold: number;
        critical_threshold: number;
        email_notifications: number;
        in_app_notifications: number;
        is_demo: number;
      }
    | undefined;

  if (!row) return null;
  return {
    ...row,
    email_notifications: Boolean(row.email_notifications),
    in_app_notifications: Boolean(row.in_app_notifications),
    is_demo: Boolean(row.is_demo),
  };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ detail: 'Authentication required. Missing Bearer token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ detail: 'Invalid or expired authentication token.' });
    return;
  }
  const user = getUserById(decoded.sub);
  if (!user) {
    res.status(401).json({ detail: 'User account not found.' });
    return;
  }
  req.user = user;
  next();
}
