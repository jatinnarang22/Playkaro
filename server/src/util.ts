import crypto from 'node:crypto';
import os from 'node:os';
import type { Request } from 'express';
import { ALLOW_LAN_UPLOAD } from './config.js';

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (0/o, 1/l/i)

export function randomId(length = 10): string {
  return Array.from(crypto.randomBytes(length), (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('');
}

export function lanIps(): string[] {
  const ips: string[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
    }
  }
  return ips;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** True when the request comes from the machine the server runs on.
 *  In dev, requests arrive through the Vite proxy (also loopback), which adds
 *  X-Forwarded-For with the real browser's address, so that is checked too. */
export function isLocalRequest(req: Request): boolean {
  if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return false;
  const fwd = req.headers['x-forwarded-for'];
  if (!fwd) return true;
  const first = String(Array.isArray(fwd) ? fwd[0] : fwd).split(',')[0]!.trim();
  return LOOPBACK.has(first);
}

export const canUpload = (req: Request): boolean => ALLOW_LAN_UPLOAD || isLocalRequest(req);

export function cleanName(name: unknown): string {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return n || 'Guest';
}
