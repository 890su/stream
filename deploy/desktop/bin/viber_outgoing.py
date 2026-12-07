# The owner's own Viber messages, typed from the phone, brought into Stream (deploy/DESKTOP.md, decision 2026-11-20).
# viber-read-out copies my outgoing (purple) bubbles from a chat; this decides WHICH chat to read and WHEN, and
# posts each message as mine (author `me` on the server). Opening a chat marks it read on the phone, so a chat is
# read right after a reply the bridge sent to it (note_sent: it is open anyway), and otherwise by the sweep — at
# most one chat every SWEEP_S: first a chat that wrote to me since it was last read, once I had REPLY_WAIT_S to
# answer on the phone; else an active chat not read for LOOK_AGAIN_S (a late reply). A chat that does not open
# waits FAIL_WAIT_S and does not hold the others up (2026-12-07: one such chat stopped all reading for a night).
# A reply the bridge itself sent from the feed is already an event, so it is skipped here (note_sent remembers it).
# Used by viber-bridge; its state lives in the bridge's state file.
import datetime, hashlib, json, subprocess, time

OUT_LIMIT = 5          # at most this many of my newest messages read from a chat at once
SWEEP_S = 300          # the sweep opens at most one chat this often
REPLY_WAIT_S = 300     # a chat that wrote to me is read this long after, so my reply from the phone can be there
LOOK_AGAIN_S = 3600    # an active chat is read again after this long, for a reply written later
ACTIVE_S = 12 * 3600   # ... while its last incoming message is this recent
FAIL_WAIT_S = 2 * 3600 # a chat that did not open (another chat came up, Viber busy) is tried again after this
SENT_TTL_S = 86400     # a feed reply is remembered this long, so its bubble is not captured as a new message
READ_TTL_S = 7 * 86400 # reads and failures older than this are forgotten
RECENT_MAX = 200


def _sha12(text):
    return hashlib.sha1(text.encode('utf-8')).hexdigest()[:12]


def note_incoming(state, chat, phone):
    """Remember a chat that just wrote to me: a candidate for the idle sweep (my reply to it may be on the phone)."""
    recent = state.setdefault('out_recent', {})
    recent[chat] = {'phone': phone or (recent.get(chat) or {}).get('phone'), 'at': time.time()}
    if len(recent) > RECENT_MAX:
        for name in sorted(recent, key=lambda n: recent[n]['at'])[:len(recent) - RECENT_MAX]:
            del recent[name]


def note_sent(state, phone, text):
    """The bridge just sent this reply from the feed: queue the chat to read (to catch phone-typed messages too),
    and remember the reply so its own bubble is not captured again."""
    now = time.time()
    sent = [s for s in state.get('out_sent', []) if now - s['at'] < SENT_TTL_S]
    sent.append({'who': phone, 'text': text.strip(), 'at': now})
    state['out_sent'] = sent[-100:]
    touched = state.setdefault('out_touched', [])
    if phone not in touched:
        touched.append(phone)


def _recently_sent(state, who, text):
    body = text.strip()
    return any(s['who'] == who and s['text'] == body for s in state.get('out_sent', []))


def _stamp(when, newer, now):
    """When a bubble was sent. A bubble shows only HH:MM, and a read goes newest first: today at its HH:MM, a day
    earlier while that is later than now or than the newer bubble of the same read (it was sent on an earlier day);
    without a time read — a second before the newer bubble, else now (the newest one is the one just written)."""
    if when and ':' in when:
        try:
            hh, mm = (int(p) for p in when.split(':'))
            stamped = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
            limit = min(now, newer) if newer else now
            while stamped > limit:
                stamped -= datetime.timedelta(days=1)
            return stamped
        except ValueError:
            pass
    return newer - datetime.timedelta(seconds=1) if newer else now


def _looks_like_phone(text):
    digits = ''.join(ch for ch in str(text) if ch.isdigit())
    return len(digits) >= 9 and all(ch.isdigit() or ch in '+ ()-' for ch in str(text))


def _read_out(who):
    """Run viber-read-out: (exit code, stdout, stderr)."""
    try:
        done = subprocess.run(['viber-read-out', who, str(OUT_LIMIT)], capture_output=True, text=True, timeout=150)
    except subprocess.TimeoutExpired:
        return 124, '', 'timeout'
    return done.returncode, done.stdout, done.stderr


def _read_chat(api, state, who, phone, log, name=None, run=_read_out):
    """Open the chat with viber-read-out, post each new outgoing message as mine. Returns the count posted, or
    None when the chat did not open. Searched by phone, a chat may not come up (another one with that number comes
    first): then it is searched by its name. Reads and failures are kept under the phone and the name both."""
    now_s = time.time()
    state['out_sweep_at'] = now_s
    keys = {k for k in (who, phone, name) if k}
    code, out, err = run(who)
    if code == 3 and name and name != who and not _looks_like_phone(name):
        log('read-out', code, who, err.strip()[-120:], '— by name')
        code, out, err = run(name)
    if code != 0:                      # 2 no window · 3 wrong chat · 4 busy · 124 timeout — try again later
        log('read-out', code, name or who, err.strip()[-120:])
        if code == 3:                  # the chat itself did not open: it waits; Viber not ready is no fault of it
            failed = state.setdefault('out_failed', {})
            for key in keys:
                failed[key] = now_s
        return None
    read = state.setdefault('out_read', {})
    for key in keys:
        read[key] = now_s
        state.get('out_failed', {}).pop(key, None)
    posted = 0
    now = datetime.datetime.now().astimezone()
    newer = None                       # the stamp of the newer bubble of this read (lines come newest first)
    for line in out.splitlines():
        try:
            message = json.loads(line)
        except ValueError:
            continue
        text = (message.get('text') or '').strip()
        chat = message.get('chat') or name or who
        ph = message.get('phone') or (phone or '')
        if not text:
            continue
        newer = _stamp(message.get('time'), newer, now)
        if _recently_sent(state, ph or chat, text):
            continue
        body = {'key': f'out|{ph or chat}|{message.get("time", "")}|{_sha12(text)}', 'chat': chat,
                'text': text, 'mine': True, 'received_at': newer.isoformat()}
        if ph:
            body['phone'] = ph
        if api('messages', body)[0] == 201:
            posted += 1
    if posted:
        log('read-out', name or who, 'mine', posted)
    return posted


def pick(state, now):
    """The chat the sweep reads now: (name, phone) or None. Due: a chat that wrote to me since it was last read and
    REPLY_WAIT_S ago (the newest such first), else an active chat not read for LOOK_AGAIN_S (the longest unread
    first). A chat that failed within FAIL_WAIT_S is left out. Reads count under the name or the phone."""
    if now - state.get('out_sweep_at', 0) < SWEEP_S:
        return None
    read, failed = state.get('out_read', {}), state.get('out_failed', {})
    last = lambda name, info, book: max(book.get(name, 0), book.get(info.get('phone') or '', 0))
    answer, again = [], []
    for name, info in state.get('out_recent', {}).items():
        if now - last(name, info, failed) < FAIL_WAIT_S:
            continue
        seen = last(name, info, read)
        if info['at'] > seen:          # wrote since the last read: once I had time to answer
            if now - info['at'] >= REPLY_WAIT_S:
                answer.append((info['at'], name, info))
        elif now - info['at'] < ACTIVE_S and now - seen >= LOOK_AGAIN_S:
            again.append((seen, name, info))
    if answer:
        _, name, info = max(answer, key=lambda row: row[0])
    elif again:
        _, name, info = min(again, key=lambda row: row[0])
    else:
        return None
    return name, info.get('phone')


def _forget(state, now):
    for book in ('out_read', 'out_failed'):
        entries = state.get(book, {})
        for key in [k for k, at in entries.items() if now - at > READ_TTL_S]:
            del entries[key]


def step(api, state, log):
    """Once per bridge round (channel healthy): read one chat's outgoing — a chat just replied to from the feed,
    else the one the sweep picks."""
    now = time.time()
    _forget(state, now)
    touched = state.get('out_touched', [])
    if touched:
        who = touched.pop(0)
        phone = who if str(who).startswith('+') else None
        _read_chat(api, state, who, phone, log)
        return
    chosen = pick(state, now)
    if chosen:
        name, phone = chosen
        _read_chat(api, state, phone or name, phone, log, name=name)
