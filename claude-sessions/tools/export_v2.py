import json, re, sys, os, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from export_chats import BASE, load, fmt, t, user_text, tool_summary, IST
from datetime import datetime

SESS = [('1bf13c8b-465a-4f97-a928-5a09048713d4', 'MAIN'),
        ('fdebda69-7138-435b-a8fd-d4670192bd01', 'FORK'),
        ('c764aa8b-858e-4b86-8c86-2c6c203acfed', 'SIDE')]

def clean_prompt(txt):
    m = re.search(r'<bash-input>(.*?)</bash-input>.*?<bash-stdout>(.*?)</bash-stdout>', txt, re.S)
    if m:
        cmd = m.group(1).strip(); out = m.group(2).strip().replace('&gt;', '>')
        last = [l for l in out.splitlines() if l.strip()]
        res = (last[-1] if last else '(no output)').strip()
        return f'(ran in own terminal) $ {cmd}\n  -> {res[:200]}', True
    return txt.strip(), False

def collect():
    ev = []; seenp = set(); seena = set()
    for sid, br in SESS:
        rows = load(f'{BASE}/{sid}.jsonl')
        for r in rows:
            ts = r.get('timestamp')
            if not ts: continue
            txt = None
            if r.get('type') == 'queue-operation' and r.get('operation') == 'enqueue':
                txt = r.get('content')
            elif r.get('type') == 'attachment' and (r.get('attachment') or {}).get('type') == 'queued_command':
                txt = r['attachment'].get('prompt')
            elif r.get('type') == 'user' and not r.get('isMeta') and r.get('toolUseResult') is None:
                txt = user_text(r.get('message', {}))
            if isinstance(txt, list):
                txt = '\n'.join(b.get('text', '') for b in txt if isinstance(b, dict))
            if txt is not None and isinstance(txt, str):
                s = txt.strip()
                if not s or s == 'None' or s.startswith('<system-reminder>') or s.startswith('Caveat:') or s.startswith('[Request interrupted'):
                    continue
                if s.startswith('<agent-message') or s.startswith('<cross-session'):
                    continue
                if s.startswith('<task-notification>'):
                    sm = re.search(r'<summary>(.*?)</summary>', s, re.S)
                    key = ('N', sm.group(1).strip() if sm else s[:80])
                    if key in seenp: continue
                    seenp.add(key)
                    ev.append((ts, br, 'EVENT', key[1]))
                    continue
                key = ('P', re.sub(r'\s+', ' ', s)[:200])
                if key in seenp: continue
                seenp.add(key)
                c, is_cmd = clean_prompt(s)
                ev.append((ts, br, 'CMD' if is_cmd else 'PROMPT', c))
            if r.get('type') == 'user' and isinstance(r.get('toolUseResult'), dict) and 'answers' in r['toolUseResult']:
                u = r.get('uuid')
                if u in seena: continue
                seena.add(u)
                qa = '\n'.join(f'  Q: {q}\n  A: {a}' for q, a in r['toolUseResult']['answers'].items())
                ev.append((ts, br, 'ANSWER', qa))
            if r.get('type') == 'assistant':
                u = r.get('uuid')
                if u in seena: continue
                seena.add(u)
                for b in r['message'].get('content', []) or []:
                    if b.get('type') == 'text' and b['text'].strip():
                        ev.append((ts, br, 'CLAUDE', b['text'].strip()))
                    elif b.get('type') == 'tool_use':
                        s = tool_summary(b)
                        if s and not s.startswith('Plan:') and not s.startswith('ToolSearch'):
                            ev.append((ts, br, 'TOOL', s))
    ev.sort(key=lambda e: e[0])
    return ev

if __name__ == '__main__':
    ev = collect()
    L = []
    lab = {'MAIN': 'main', 'FORK': 'fork', 'SIDE': 'side'}
    tools = []
    def flush():
        if tools:
            L.append(f'           ... {len(tools)} action(s): ' + '; '.join(x[:90] for x in tools[:6]) + (' ...' if len(tools) > 6 else ''))
            tools.clear()
    for ts, br, k, txt in ev:
        stamp = t(ts).strftime('%H:%M:%S')
        if k == 'TOOL':
            tools.append(txt); continue
        flush()
        tag = {'PROMPT': 'PROMPT ENGINEER', 'CMD': 'PROMPT ENGINEER', 'CLAUDE': 'PRODUCT ENGINEER',
               'ANSWER': 'PROMPT ENGINEER - answers', 'EVENT': 'SUBAGENT'}[k]
        L.append(''); L.append(f'[{stamp} IST | {lab[br]}] {tag}')
        L.append(txt if k != 'EVENT' else '  ' + txt)
    flush()
    open(sys.argv[1], 'w').write('\n'.join(L).replace('—', '-') + '\n')
    # prompt list
    with open(sys.argv[2], 'w') as f:
        for ts, br, k, txt in ev:
            if k in ('PROMPT', 'CMD', 'ANSWER'):
                f.write(f'{fmt(ts)} [{br}] {k}: {txt[:600]}\n')
