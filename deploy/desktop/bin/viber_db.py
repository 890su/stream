# Viber messages from Viber's own database (deploy/DESKTOP.md, 2026-12-10), for viber-bridge.
# viber-db (deploy/desktop/viber-db/main.cpp) opens the encrypted ~/.ViberPC/<number>/viber.db read-only through
# Viber's own SQLite plugin with the key viber-keyhook.so saved at Viber's start. Events newer than the last one taken
# become messages for POST /api/viber/messages: incoming and mine (typed on the phone), exact time, the chat's phone,
# photos and files from PayloadPath. Nothing on screen is touched, so no chat is marked read.
import glob, json, os, subprocess, time
from datetime import datetime, timezone

HOME = os.path.expanduser('~')
KEY = os.path.join(HOME, '.viber-dbkey')
VIBER_DB = '/usr/local/lib/viber-db/viber-db'
BATCH = 50
MEDIA_WAIT_S = 120        # a photo or file Viber is still downloading: wait this long for PayloadPath, then a label
SENT_SKIP_S = 600         # my reply sent from Stream comes back as my message in the base: skipped, already in the feed
BACKFILL_S = 2 * 86400    # on the first start, catch up on these days (the server matches what the old bridge wrote)
# MessageType → what an empty message stands for when its file is not on the desktop (voice, video not downloaded…).
# 11 is a file (a PDF, a document…: its name and size in Info, 2026-12-19 — not a voice message as thought before); Viber downloads a
# document only when it is pressed, so the label names the file.
LABELS = {2: '📷 Фото', 3: '🎬 Видео', 4: '🖼 Стикер', 11: '📎 Файл', 10: '👤 Контакт', 14: '📍 Место'}
FILE_TYPE = 11
SKIP_TYPES = {72}         # service rows without text (seen 2026-12-10 in both directions)
ISOLATES = dict.fromkeys(map(ord, '\u2066\u2067\u2068\u2069'))   # Viber wraps names in invisible direction marks


def clean(name):
    return (name or '').translate(ISOLATES).strip()

# Viber 29.7 (2026-12-31, base version 83) keeps calls apart: Events lost Type, CallType and CallStatus, every row is a
# message. `{type}` is e.Type where the column is there, else 0 (kind()).
QUERY = """SELECT e.EventID AS id, e.Token AS token, e.TimeStamp AS ts, e.Direction AS dir, {type} AS type,
  e.MessageType AS mt, e.Body AS body, e.PayloadPath AS path, e.Info AS info, ci.Token AS chat_token, ci.Name AS chat_name,
  COALESCE(NULLIF(c.Name, ''), NULLIF(c.ClientName, ''), c.Number) AS sender,
  p.Number AS peer_phone, COALESCE(NULLIF(p.Name, ''), NULLIF(p.ClientName, ''), p.Number) AS peer_name,
  (SELECT count(*) FROM ChatRelation r WHERE r.ChatID = e.ChatID AND r.ContactID <> me.ContactID) AS others
FROM Events e
  JOIN (SELECT COALESCE((SELECT ContactID FROM Contact WHERE Number = ?), 1) AS ContactID) me
  LEFT JOIN ChatInfo ci ON ci.ChatID = e.ChatID
  LEFT JOIN Contact c ON c.ContactID = e.ContactID
  LEFT JOIN Contact p ON p.ContactID = (SELECT min(r.ContactID) FROM ChatRelation r WHERE r.ChatID = e.ChatID AND r.ContactID <> me.ContactID)
WHERE e.EventID > ? ORDER BY e.EventID LIMIT """ + str(BATCH)


class DbError(Exception):
    """The base cannot be read (no key yet, the key changed, Viber not signed in): the channel shows it."""


def account():
    """(path of viber.db, my number) of the signed-in account, or raise."""
    found = [path for path in glob.glob(os.path.join(HOME, '.ViberPC', '*', 'viber.db')) if os.path.basename(os.path.dirname(path)).isdigit()]
    if not found:
        raise DbError('Нет базы Viber — вход по QR не выполнен')
    path = max(found, key=os.path.getmtime)
    return path, '+' + os.path.basename(os.path.dirname(path))


_columns = {}


def kind(alias):
    """`<alias>.Type` while Viber's Events still has it (calls in it), else 0: every row is a message (Viber 29.7)."""
    if 'Events' not in _columns:
        _columns['Events'] = {row['name'] for row in query('SELECT name FROM pragma_table_info(?)', 'Events')}
    return f'{alias}.Type' if 'Type' in _columns['Events'] else '0'


def query(sql, *binds):
    try:
        return _query(sql, *binds)
    except DbError:
        _columns.clear()                                      # Viber may have just changed its base: ask again
        raise


def _query(sql, *binds):
    path, _ = account()
    if not os.path.exists(KEY):
        raise DbError('Нет ключа базы Viber — Viber ещё не перезапускался с viber-keyhook')
    done = subprocess.run([VIBER_DB, path, KEY, sql, *[str(b) for b in binds]], capture_output=True, text=True, timeout=60)
    if done.returncode != 0:
        raise DbError(f'База Viber не читается ({done.returncode}): {done.stderr.strip()[-200:]}')
    return [json.loads(line) for line in done.stdout.splitlines() if line.strip()]


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat()


def start(state, now=None):
    """The first run: begin BACKFILL_S back; events up to now are marked backfill (the server matches old ones)."""
    if 'db_last' in state:
        return
    now = now or time.time()
    _, me = account()
    first = query('SELECT ifnull(max(EventID), 0) AS m FROM Events WHERE TimeStamp < ?', int((now - BACKFILL_S) * 1000))
    last = query('SELECT ifnull(max(EventID), 0) AS m FROM Events')
    state['db_last'] = first[0]['m'] if first else 0
    state['db_backfill_to'] = last[0]['m'] if last else 0


def note_sent(state, phone, text, action=None):
    """A reply viber-send just sent from Stream: its copy in the base is not posted again as mine; its token goes to
    Stream with the action (POST sent), so the reply gets ✓✓ when the other side sees it (viber_reads.py)."""
    sent = [item for item in state.get('db_sent', []) if time.time() - item['at'] < SENT_SKIP_S]
    sent.append({'phone': phone, 'text': text.strip(), 'at': time.time(), **({'action': action} if action else {})})
    state['db_sent'] = sent[-50:]


def sent_from_stream(state, row):
    for item in state.get('db_sent', []):
        if item['phone'] == row.get('peer_phone') and item['text'] == (row.get('body') or '').strip() and row['ts'] / 1000 >= item['at'] - 120:
            state['db_sent'].remove(item)
            return item
    return None


def _find(value, key):
    """The first `key` anywhere in Info's JSON."""
    if isinstance(value, dict):
        if key in value:
            return value[key]
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            found = _find(item, key)
            if found is not None:
                return found
    return None


def file_label(info):
    """«📎 name.pdf · 120 КБ» from a file row's Info, or the plain label when Info says nothing."""
    try:
        data = json.loads(info or '{}')
    except ValueError:
        data = {}
    name = clean(str(_find(data, 'FileName') or ''))
    try:
        size = int(_find(data, 'FileSize') or 0)
    except (TypeError, ValueError):
        size = 0
    if not name:
        return LABELS[FILE_TYPE]
    if size >= 1024 * 1024:
        return f"📎 {name} · {str(round(size / 1024 / 1024, 1)).replace('.', ',')} МБ"
    if size:
        return f"📎 {name} · {max(1, round(size / 1024))} КБ"
    return f"📎 {name}"


def message_of(row, state, upload, now=None):
    """One base row → ('skip', None) | ('wait', None) | ('post', message for /api/viber/messages)
    | ('sent', {action, key} for /api/viber/sent: my reply from Stream, found in the base)."""
    now = now or time.time()
    if row.get('type') != 0 or row.get('mt') in SKIP_TYPES or not row.get('token'):
        return 'skip', None                                   # calls and service rows
    if not row.get('others'):
        return 'skip', None                                   # «Мои заметки» and other chats with no one else
    mine = row.get('dir') == 1
    group = bool(row.get('chat_token')) or (row.get('others') or 0) > 1
    if mine and not group:
        reply = sent_from_stream(state, row)
        if reply:
            return ('sent', {'action': reply['action'], 'key': f"db|{row['token']}"}) if reply.get('action') else ('skip', None)
    text = (row.get('body') or '').strip()
    media = []
    path = row.get('path')
    if path and os.path.isfile(path):
        ref = upload(path)
        if ref:
            media.append(ref)
    elif not text and row.get('mt') in LABELS and now - row['ts'] / 1000 < MEDIA_WAIT_S:
        return 'wait', None                                   # Viber is downloading the file
    if not text and not media:
        text = file_label(row.get('info')) if row.get('mt') == FILE_TYPE else LABELS.get(row.get('mt'), '')
        if not text:
            return 'skip', None
    if group and not mine and text and clean(row.get('sender')):
        text = f"{clean(row['sender'])}: {text}"
    message = {'key': f"db|{row['token']}", 'text': text, 'received_at': iso(row['ts'])}
    if group:
        message.update(chat=(clean(row.get('chat_name')) or 'Группа Viber')[:200], group=True)
    else:
        message['chat'] = (clean(row.get('peer_name')) or row.get('peer_phone') or 'Viber')[:200]
        phone = row.get('peer_phone') or ''
        if phone.startswith('+') and phone[1:].isdigit():
            message['phone'] = phone
    if mine:
        message['mine'] = True
    if media:
        message['media'] = media
    if row['id'] <= state.get('db_backfill_to', 0):
        message['backfill'] = True
    return 'post', message


def step(state, api, upload, log):
    """Post new rows in order; the mark moves only past rows posted or skipped. Returns how many were posted."""
    start(state)
    _, me = account()
    posted = 0
    for row in query(QUERY.format(type=kind('e')), me, state['db_last']):
        verdict, message = message_of(row, state, upload)
        if verdict == 'wait':
            break
        if verdict == 'sent':
            status, _ = api('sent', message)
            if status >= 500 or status == 401:
                break
        if verdict == 'post':
            status, _ = api('messages', message)
            if status >= 500 or status == 401:
                log('message not accepted', status)
                break                                         # Stream down or the token wrong: again next round
            if status >= 400:
                log('message rejected', status, message['chat'])
            else:
                posted += 1
                log('message', status, 'mine' if message.get('mine') else 'theirs', message['chat'], 'phone' if message.get('phone') else '')
        state['db_last'] = row['id']
    return posted
