import { Router } from 'express';
import { ImapFlow } from 'imapflow';

// Mounted behind requireAdmin. Reads ONLY mail sent by Upwork, Indeed, WorkIndia and Apna, and only its sender, subject, date and
// read/unread flag. The mailbox is opened read-only: nothing is marked, moved, deleted or sent.
const SOURCES = { upwork: ['upwork.com'], indeed: ['indeed.com', 'indeedemail.com'], workindia: ['workindia.in'], apna: ['apna.co'] };
const QUERY = `from:(${Object.values(SOURCES).flat().join(' OR ')}) newer_than:30d`;
const CACHE_MS = 60 * 1000;
const LIMIT = 30;

/** The platform id, or null. Checks the real sender domain, so look-alike addresses are ignored. */
export function sourceOf(address = '') {
  const domain = address.toLowerCase().split('@').pop();
  return Object.keys(SOURCES).find((id) => SOURCES[id].some((d) => domain === d || domain.endsWith(`.${d}`))) ?? null;
}

export function toItem(message) {
  const sender = message.envelope?.from?.[0];
  const source = sourceOf(sender?.address);
  if (!source) return null;
  const messageId = message.envelope.messageId?.replace(/[<>]/g, '');
  return {
    id: String(message.uid),
    source,
    from: sender.name || sender.address,
    subject: message.envelope.subject || '(no subject)',
    date: message.envelope.date,
    unread: !message.flags?.has('\\Seen'),
    url: messageId
      ? `https://mail.google.com/mail/u/0/#search/rfc822msgid%3A${encodeURIComponent(messageId)}`
      : 'https://mail.google.com/mail/u/0/',
  };
}

async function load(user, pass) {
  const client = new ImapFlow({ host: 'imap.gmail.com', port: 993, secure: true, auth: { user, pass }, logger: false, socketTimeout: 15000 });
  client.on('error', () => {}); // failures are reported by the awaited calls below
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      const uids = (await client.search({ gmraw: QUERY }, { uid: true })) || [];
      const items = [];
      if (uids.length) {
        for await (const message of client.fetch(uids.slice(-LIMIT), { uid: true, envelope: true, flags: true }, { uid: true })) {
          const item = toItem(message);
          if (item) items.push(item);
        }
      }
      return items.sort((a, b) => new Date(b.date) - new Date(a.date));
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
}

let cache = { at: 0, data: null };

const router = Router();

router.get('/', async (_req, res) => {
  const user = process.env.ALERTS_GMAIL_USER;
  const pass = process.env.ALERTS_GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) return res.json({ ok: true, connected: false, items: [], error: '' });

  if (!cache.data || Date.now() - cache.at > CACHE_MS) {
    try {
      cache = { at: Date.now(), data: { connected: true, items: await load(user, pass), error: '' } };
    } catch (err) {
      console.error('Work mail check failed:', err.message);
      const error = err.authenticationFailed ? 'Gmail rejected the app password.' : 'Gmail could not be reached.';
      cache = { at: Date.now(), data: { connected: false, items: [], error } };
    }
  }
  res.json({ ok: true, ...cache.data });
});

export default router;
