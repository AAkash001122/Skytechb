import { Router } from 'express';
import { ImapFlow } from 'imapflow';

// Mounted behind requireAdmin. Shows the admin's own Gmail inbox: only sender, subject, date and read/unread flag, never the
// body or attachments. The mailbox is opened read-only: nothing is marked, moved, deleted or sent, and nothing is stored.
const SOURCES = {
  upwork: ['upwork.com'],
  indeed: ['indeed.com', 'indeedemail.com'],
  naukri: ['naukri.com'],
  apna: ['apna.co'],
  linkedin: ['linkedin.com'],
  workindia: ['workindia.in'],
};
const QUERY = `from:(${Object.values(SOURCES).flat().join(' OR ')}) newer_than:90d`;
const CACHE_MS = 60 * 1000;
const PLATFORM_LIMIT = 250;
const INBOX_LIMIT = 75;

// Job sites have no public API, so activity is read from the subject lines of the mails they send.
const APPLIED = /\byou(?:'ve| have)? (?:successfully )?applied\b|\bsuccessfully applied\b|\bapplication (?:was |has been |is )?(?:sent|submitted|received|viewed)\b|\byour application\b|^indeed application:|\bproposal (?:was |has been )?submitted\b/i;
const MESSAGE = /\bsent you (?:a )?(?:new )?message\b|\bnew messages?\b|\bmessaged you\b|\bmessage from\b|\bunread messages?\b|\binmail\b|\binterview\b|\breplied\b/i;

/** 'applied', 'message' or 'alert' (any other notification). */
export function kindOf(subject = '') {
  if (APPLIED.test(subject)) return 'applied';
  if (MESSAGE.test(subject)) return 'message';
  return 'alert';
}

/** The platform id, or null. Checks the real sender domain, so look-alike addresses are ignored. */
export function sourceOf(address = '') {
  const domain = address.toLowerCase().split('@').pop();
  return Object.keys(SOURCES).find((id) => SOURCES[id].some((d) => domain === d || domain.endsWith(`.${d}`))) ?? null;
}

/** One inbox row. `source` is null when the mail is not from a job platform. */
export function toItem(message) {
  const sender = message.envelope?.from?.[0];
  const source = sourceOf(sender?.address);
  const messageId = message.envelope?.messageId?.replace(/[<>]/g, '');
  const subject = message.envelope?.subject || '(no subject)';
  return {
    id: String(message.uid),
    source,
    kind: source ? kindOf(subject) : null,
    from: sender?.name || sender?.address || 'Unknown sender',
    address: sender?.address || '',
    subject,
    date: message.envelope?.date,
    unread: !message.flags?.has('\\Seen'),
    url: messageId
      ? `https://mail.google.com/mail/u/0/#search/rfc822msgid%3A${encodeURIComponent(messageId)}`
      : 'https://mail.google.com/mail/u/0/',
  };
}

const FIELDS = { uid: true, envelope: true, flags: true };
const newestFirst = (a, b) => new Date(b.date) - new Date(a.date);

async function collect(client, range, options) {
  const items = [];
  for await (const message of client.fetch(range, FIELDS, options)) items.push(toItem(message));
  return items.sort(newestFirst);
}

async function load(user, pass) {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false, socketTimeout: 15000 });
  client.on('error', () => {}); // failures are reported by the awaited calls below
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const total = client.mailbox.exists;
      const inbox = total ? await collect(client, `${Math.max(1, total - INBOX_LIMIT + 1)}:*`) : [];
      const inboxUnread = ((await client.search({ seen: false }, { uid: true })) || []).length;
      const uids = (await client.search({ gmraw: QUERY }, { uid: true })) || [];
      const found = uids.length ? await collect(client, uids.slice(-PLATFORM_LIMIT), { uid: true }) : [];
      return { items: found.filter((m) => m.source), inbox, inboxUnread };
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
}

let cache = { at: 0, data: null };

const EMPTY = { items: [], inbox: [], inboxUnread: 0 };

const router = Router();

router.get('/', async (_req, res) => {
  const user = process.env.ALERTS_GMAIL_USER;
  const pass = process.env.ALERTS_GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) return res.json({ ok: true, connected: false, ...EMPTY, error: '' });

  if (!cache.data || Date.now() - cache.at > CACHE_MS) {
    try {
      cache = { at: Date.now(), data: { connected: true, ...(await load(user, pass)), error: '' } };
    } catch (err) {
      console.error('Work mail check failed:', err.message);
      const error = err.authenticationFailed ? 'Gmail rejected the app password.' : 'Gmail could not be reached.';
      cache = { at: Date.now(), data: { connected: false, ...EMPTY, error } };
    }
  }
  res.json({ ok: true, ...cache.data });
});

export default router;
