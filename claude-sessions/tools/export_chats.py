"""Export Claude Code chat history for the music-orchestra-team project to plain text.

Roles:
  Senior Prompt Engineer  = the human (Sagar), who writes the prompts
  Senior Product Engineer = Claude (main session), who builds the product
  Subagents               = background agents the product engineer dispatched
"""
import json, sys, os, glob
from datetime import datetime, timezone, timedelta

IST = timezone(timedelta(hours=5, minutes=30))
BASE = os.path.expanduser('~/.claude/projects/-Users-sagarjethi-project-hackthon-music-orchestra-team')
SESSIONS = [
    ('1bf13c8b-465a-4f97-a928-5a09048713d4', 'Main build session: "Local peer-to-peer music generation"'),
    ('fdebda69-7138-435b-a8fd-d4670192bd01', 'Forked build session: "Local peer-to-peer music generation (fork)"'),
    ('c764aa8b-858e-4b86-8c86-2c6c203acfed', 'Side session: "Project overview"'),
]
SKIP_CURRENT = '90d96aac-f9fb-4004-bfab-2d7291c93fdf'  # this export request itself

def t(ts):
    return datetime.fromisoformat(ts.replace('Z', '+00:00')).astimezone(IST)

def fmt(ts):
    return t(ts).strftime('%Y-%m-%d %H:%M:%S IST')

def load(path):
    out = []
    for line in open(path):
        try:
            out.append(json.loads(line))
        except Exception:
            pass
    return out

def tool_summary(block):
    name = block.get('name', '?')
    inp = block.get('input', {}) or {}
    for key in ('description', 'command', 'file_path', 'pattern', 'url', 'query', 'prompt', 'skill'):
        if key in inp and isinstance(inp[key], str):
            v = inp[key].strip().replace('\n', ' ')
            return f'{name}: {v[:160]}'
    if name.endswith('update_plan'):
        items = inp.get('items')
        if items:
            return 'Plan: ' + ' | '.join(i.get('content', '') for i in items)
        return None
    return name

def user_text(msg):
    c = msg.get('content')
    if isinstance(c, str):
        return c
    parts = []
    for b in c or []:
        if b.get('type') == 'text':
            parts.append(b['text'])
    return '\n'.join(parts)

def is_noise(text):
    s = text.strip()
    return (not s or s.startswith('<system-reminder>') or s.startswith('<local-command')
            or s.startswith('<command-') or s.startswith('[Request interrupted')
            or s.startswith('<task-notification>') or s.startswith('Caveat:'))

def events_for(rows, seen):
    ev = []
    for r in rows:
        u = r.get('uuid')
        if r.get('type') not in ('user', 'assistant') or not u or u in seen:
            continue
        seen.add(u)
        ts = r.get('timestamp')
        msg = r.get('message', {})
        if r['type'] == 'user':
            if r.get('isMeta') or r.get('toolUseResult') is not None:
                continue
            txt = user_text(msg)
            if '<task-notification>' in txt:
                # background agent finished
                import re
                summ = re.search(r'<summary>(.*?)</summary>', txt, re.S)
                ev.append((ts, 'EVENT', 'Background agent reported back: ' + (summ.group(1).strip() if summ else '')))
                continue
            if is_noise(txt):
                continue
            ev.append((ts, 'PROMPT', txt.strip()))
        else:
            for b in msg.get('content', []) or []:
                if b.get('type') == 'text' and b['text'].strip():
                    ev.append((ts, 'CLAUDE', b['text'].strip()))
                elif b.get('type') == 'tool_use':
                    s = tool_summary(b)
                    if s:
                        ev.append((ts, 'TOOL', s))
    return ev

def subagents():
    res = []
    for d in glob.glob(f'{BASE}/*/subagents'):
        for meta in glob.glob(f'{d}/*.meta.json'):
            m = json.load(open(meta))
            rows = load(meta.replace('.meta.json', '.jsonl'))
            msgs = [r for r in rows if r.get('type') in ('user', 'assistant') and r.get('timestamp')]
            if not msgs:
                continue
            first_prompt = ''
            for r in msgs:
                if r['type'] == 'user':
                    first_prompt = user_text(r['message']); break
            final = ''
            for r in reversed(msgs):
                if r['type'] == 'assistant':
                    txt = '\n'.join(b['text'] for b in r['message'].get('content', []) if b.get('type') == 'text').strip()
                    if txt:
                        final = txt; break
            res.append(dict(desc=m.get('description'), model=m.get('model'), finished=m.get('finished', False),
                            start=msgs[0]['timestamp'], end=msgs[-1]['timestamp'], prompt=first_prompt, final=final))
    return sorted(res, key=lambda x: x['start'])

def main(out):
    seen = set()
    L = []
    w = L.append
    w('AIRTAAL / MUSIC-ORCHESTRA-TEAM - RAW CHAT HISTORY EXPORT')
    w('=' * 78)
    w(f'Exported: {datetime.now(IST).strftime("%Y-%m-%d %H:%M IST")}')
    w('Source: Claude Code transcripts for /Users/sagarjethi/project/hackthon/music-orchestra-team')
    w('Roles: [PROMPT ENGINEER] = Sagar (senior prompt engineer, human)')
    w('       [PRODUCT ENGINEER] = Claude (senior product engineer, main agent)')
    w('       [tool] = an action the product engineer took (one line each)')
    w('All times are IST (UTC+05:30).')
    w('')
    for sid, title in SESSIONS:
        rows = load(f'{BASE}/{sid}.jsonl')
        ev = events_for(rows, seen)
        if not ev:
            continue
        w('#' * 78)
        w(f'SESSION: {title}')
        w(f'Session id: {sid}')
        if sid.startswith('fdebda69'):
            w('Note: this is a fork of the main session. Messages shared with the main')
            w('session are not repeated; only what happened after the fork is shown.')
        w(f'Span: {fmt(ev[0][0])}  ->  {fmt(ev[-1][0])}')
        w('#' * 78)
        w('')
        for ts, kind, txt in ev:
            stamp = t(ts).strftime('%H:%M:%S')
            if kind == 'PROMPT':
                w(f'[{stamp}] [PROMPT ENGINEER]')
                w(txt); w('')
            elif kind == 'CLAUDE':
                w(f'[{stamp}] [PRODUCT ENGINEER]')
                w(txt); w('')
            elif kind == 'TOOL':
                w(f'[{stamp}]     [tool] {txt}')
            else:
                w(f'[{stamp}] [EVENT] {txt}'); w('')
        w('')
    w('#' * 78)
    w('BACKGROUND SUBAGENTS DISPATCHED BY THE PRODUCT ENGINEER')
    w('#' * 78)
    w('')
    for i, s in enumerate(subagents(), 1):
        w(f'--- Subagent {i}: {s["desc"]}  (model: {s["model"]})')
        w(f'    Start {fmt(s["start"])}  End {fmt(s["end"])}  Finished: {s["finished"]}')
        w('    BRIEF:')
        w(s['prompt'].strip()); w('')
        w('    FINAL REPORT:')
        w(s['final'] or '(no final text)'); w('')
    open(out, 'w').write('\n'.join(L).replace('—', '-') + '\n')

if __name__ == '__main__':
    main(sys.argv[1])
