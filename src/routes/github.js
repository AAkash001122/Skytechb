import { Router } from 'express';

// Mounted behind requireAdmin. The token stays on the server; the browser only receives the summary below.
const USER = () => process.env.GITHUB_USERNAME || 'AAkash001122';
const CACHE_MS = 60 * 1000; // GitHub limits how often its API may be called

let cache = { at: 0, data: null };

async function gh(path, token) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'skytech-admin',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(res.status === 401 ? 'The GitHub token is invalid or expired.' : `GitHub answered ${res.status}.`);
  return res.json();
}

// API URLs are turned into normal github.com pages.
const webUrl = (n) => {
  const api = n.subject?.url;
  if (!api) return n.repository?.html_url ?? 'https://github.com/notifications';
  return api.replace('https://api.github.com/repos/', 'https://github.com/').replace('/pulls/', '/pull/').replace('/commits/', '/commit/');
};

async function load() {
  const token = process.env.GITHUB_TOKEN;
  const errors = [];
  const safe = (promise) => promise.catch((err) => { errors.push(err.message); return null; });

  const [profile, repos, notifications] = await Promise.all([
    safe(gh(`/users/${USER()}`, token)),
    safe(gh(`/users/${USER()}/repos?sort=pushed&per_page=6`, token)),
    token ? safe(gh('/notifications?per_page=20', token)) : null,
  ]);

  return {
    connected: Boolean(token && notifications),
    error: errors[0] ?? '',
    profile: profile && {
      login: profile.login,
      name: profile.name,
      avatar: profile.avatar_url,
      bio: profile.bio,
      repos: profile.public_repos,
      followers: profile.followers,
      following: profile.following,
    },
    repos: (repos ?? []).map((r) => ({ name: r.name, url: r.html_url, description: r.description, language: r.language, stars: r.stargazers_count, pushedAt: r.pushed_at })),
    notifications: (notifications ?? []).map((n) => ({
      id: n.id,
      title: n.subject?.title,
      type: n.subject?.type,
      repo: n.repository?.full_name,
      reason: n.reason?.replace(/_/g, ' '),
      updatedAt: n.updated_at,
      url: webUrl(n),
    })),
  };
}

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    if (!cache.data || Date.now() - cache.at > CACHE_MS) cache = { at: Date.now(), data: await load() };
    res.json({ ok: true, ...cache.data });
  } catch (err) {
    next(err);
  }
});

export default router;
