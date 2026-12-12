import { createHash, randomBytes } from 'node:crypto';
export const validToken = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const tokenHash = value => createHash('sha256').update(value).digest('hex');
export const createCode = () => randomBytes(6).toString('hex').toUpperCase();
export const normalizeCode = value => typeof value === 'string' ? value.toUpperCase().replace(/[\s-]/g,'') : '';
export const validCode = value => /^[A-F0-9]{12}$/.test(value);
export const activeMembership = m => m?.status === 'active' && (!m.expires_at || Date.parse(m.expires_at) > Date.now());
export const bearer = value => { const token = value?.startsWith('Bearer ') ? value.slice(7) : ''; return validToken(token) ? token : null; };
