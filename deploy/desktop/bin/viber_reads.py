# Read state from Viber's own database (deploy/DESKTOP.md, 2026-12-31), for viber-bridge after viber_db.step.
# Viber keeps per chat (ChatInfo) the token of the last message read on any device (`LastReadMessageToken`: I read
# it on the phone, the desktop learns it) and of my last message the other side has seen (`LastSeenMessageToken`).
# Tokens grow with time, so «at or before» is a comparison of numbers. A chat whose marks changed since the last round
# is told to POST /api/viber/reads: `read` — its newest incoming message at or before my mark (Stream writes one
# `read_up_to` when its boundary moves), `seen` — my messages up to the other side's mark (✓✓ прочитано).
# Only messages the bridge has already posted are named (EventID ≤ db_last); a chat waiting for one is tried again.
import time

CHATS_PER_ROUND = 50       # the first round goes through every chat: 50 at a time, every 3 s, not a burst
SEEN_DAYS = 7              # ✓✓ for my messages of the last week; older ones are not worth an event each
FIRST_READ_DAYS = 30       # on the first round, a chat last read more than a month ago is only remembered
SKIP_TYPES = '(72)'        # service rows without text (viber_db.SKIP_TYPES)

CHATS = 'SELECT ChatID AS chat, LastReadMessageToken AS r, LastSeenMessageToken AS s FROM ChatInfo'
# The newest incoming message of each chat at or before my mark.
NEWEST_READ = """SELECT ci.ChatID AS chat, e.Token AS token, e.EventID AS id, e.TimeStamp AS ts FROM ChatInfo ci
  JOIN Events e ON e.EventID = (SELECT x.EventID FROM Events x WHERE x.ChatID = ci.ChatID AND x.Direction = 0 AND {kind_x} = 0
    AND x.MessageType NOT IN {skip} AND x.Token <= ci.LastReadMessageToken ORDER BY x.Token DESC LIMIT 1)
  WHERE ci.ChatID IN ({chats})"""
# My messages of these chats since then, up to the other side's mark.
MINE_SEEN = """SELECT e.ChatID AS chat, e.Token AS token, e.EventID AS id FROM Events e JOIN ChatInfo ci ON ci.ChatID = e.ChatID
  WHERE e.ChatID IN ({chats}) AND e.Direction = 1 AND {kind_e} = 0 AND e.TimeStamp > ? AND e.Token <= ci.LastSeenMessageToken
  ORDER BY e.Token DESC LIMIT 500"""


def number(value):
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def changed(state, rows):
    """Chats whose marks moved since the last round (all of them the first time), at most CHATS_PER_ROUND."""
    known = state.get('db_reads', {})
    out = []
    for row in rows:
        marks = [number(row.get('r')), number(row.get('s'))]
        if known.get(str(row['chat'])) != marks:
            out.append((row['chat'], marks))
    return out[:CHATS_PER_ROUND]


def plan(state, chats, newest, mine, now=None):
    """What to tell Stream about these chats, and which of them are done: (read keys, seen keys, {chat: marks})."""
    now = now or time.time()
    first = not state.get('db_reads_ready')                    # the first pass through all chats is not over yet
    last = state.get('db_last', 0)
    known = state.get('db_reads', {})
    read, seen, done = [], [], {}
    for chat, (r, s) in chats:
        top = next((row for row in newest if row['chat'] == chat and number(row['token']) <= r), None)
        if top and top['id'] > last:
            continue                                            # not posted yet: this chat again next round
        if top and not (first and now - top['ts'] / 1000 > FIRST_READ_DAYS * 86400):
            read.append(f"db|{top['token']}")
        before = (known.get(str(chat)) or [0, 0])[1]
        own = [row for row in mine if row['chat'] == chat and before < number(row['token']) <= s]
        if any(row['id'] > last for row in own):
            continue
        seen.extend(f"db|{row['token']}" for row in own)
        done[str(chat)] = [r, s]
    return read, seen, done


def step(state, query, api, log, now=None, kind=lambda alias: f'{alias}.Type'):
    """One round: ask Viber's base, tell Stream, remember the chats told. Returns how many chats were told. `kind` —
    viber_db.kind: Type where Viber still has it."""
    now = now or time.time()
    chats = changed(state, query(CHATS))
    if not chats:
        state['db_reads_ready'] = True
        return 0
    ids = ','.join(str(int(chat)) for chat, _ in chats)        # numbers from the base itself
    newest = query(NEWEST_READ.format(skip=SKIP_TYPES, chats=ids, kind_x=kind('x')))
    mine = query(MINE_SEEN.format(chats=ids, kind_e=kind('e')), int((now - SEEN_DAYS * 86400) * 1000))
    read, seen, done = plan(state, chats, newest, mine, now)
    if read or seen:
        status, _ = api('reads', {'read': read, 'seen': seen})
        if status >= 400:
            log('reads not accepted', status)
            return 0                                            # again next round
        log('reads', len(read), 'seen', len(seen))
    state.setdefault('db_reads', {}).update(done)
    return len(done)
