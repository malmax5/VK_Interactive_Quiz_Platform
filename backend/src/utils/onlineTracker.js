const ONLINE_TTL_MS = 5 * 60 * 1000;

const onlineUsersLastSeen = new Map();

const normalizeIp = (rawIp) => {
  const ip = String(rawIp || '').trim();
  if (!ip) return 'unknown';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
};

const buildVisitorKey = (req) => {
  const visitorId = String(req?.headers?.['x-visitor-id'] || req?.query?.visitorId || '').trim();
  if (visitorId) return `g:${visitorId}`;

  const userId = req?.userId;
  if (userId) return `u:${userId}`;

  const ip = normalizeIp(req?.ip || req?.socket?.remoteAddress);
  const userAgent = String(req?.headers?.['user-agent'] || '').trim().toLowerCase();
  return `g:${ip}:${userAgent}`;
};

const pruneStale = (now = Date.now()) => {
  for (const [key, lastSeen] of onlineUsersLastSeen.entries()) {
    if (now - lastSeen > ONLINE_TTL_MS) {
      onlineUsersLastSeen.delete(key);
    }
  }
};

export const touchOnlineActivity = (req) => {
  const key = buildVisitorKey(req);
  onlineUsersLastSeen.set(key, Date.now());
  pruneStale();
};

export const clearOnlineActivity = (req) => {
  const key = buildVisitorKey(req);
  onlineUsersLastSeen.delete(key);
  pruneStale();
};

export const recordOnlineActivity = (req, res, next) => {
  if (String(req?.path || '').startsWith('/api') && req?.path !== '/api/users/presence/leave') {
    touchOnlineActivity(req);
  }

  next();
};

export const getOnlineUsersCount = () => {
  pruneStale();
  return onlineUsersLastSeen.size;
};
