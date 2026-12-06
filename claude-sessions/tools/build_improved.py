import sys, os, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from export_chats import subagents, t, fmt, IST
from export_v2 import collect
from datetime import datetime
REPO = '/Users/sagarjethi/project/hackthon/music-orchestra-team'
ev = collect()
W = []; w = W.append
def rule(c='='): w(c * 78)

first, last = t(ev[0][0]), t(ev[-1][0])
el = last - first
prompts = [e for e in ev if e[2] == 'PROMPT']
cmds = [e for e in ev if e[2] == 'CMD']
answers = [e for e in ev if e[2] == 'ANSWER']
claude = [e for e in ev if e[2] == 'CLAUDE']
tools = [e for e in ev if e[2] == 'TOOL']
subs = subagents()

rule(); w('AIRTAAL - CLAUDE CODE SESSION LOG (IMPROVED, WITH TIME LOG)'); rule()
w('Project   : AirTaal (repo folder music-orchestra-team, GitHub sagarjethi/music-claude)')
w('Event     : Claude Code Build Day, GIFT City Gandhinagar')
w(f'Date      : {first.strftime("%A %d %B %Y")}')
w(f'Window    : {first.strftime("%H:%M:%S")} -> {last.strftime("%H:%M:%S")} IST  (elapsed {el.seconds//3600}h {el.seconds%3600//60}m)')
w(f'Exported  : {datetime.now(IST).strftime("%Y-%m-%d %H:%M IST")} (sessions were still open; anything after this is not included)')
w('Live app  : https://music-orchestra-team.vercel.app')
w('')
w('WHO IS WHO')
w('  PROMPT ENGINEER  Sagar, senior prompt engineer. Writes every prompt, makes the product calls.')
w('  PRODUCT ENGINEER Claude (Opus 5.5) in Claude Code, senior product engineer. Designs, plans,')
w('                   builds, reviews and ships. Ran as three parallel sessions:')
w('                     main = team lead: design, plan, subagent build of Tasks 1-4, reviews')
w('                     fork = forked at 18:51 to own the playable demo, Vercel deploy, play-along,')
w('                            real instrument samples; named "senior smart product engineer" at 19:05')
w('                     side = project overview, product pitch rewrite, submission form text')
w('  SUBAGENTS        Background Claude agents the product engineer dispatched (roster below).')
w('')
w('BY THE NUMBERS')
w(f'  Prompts written by the prompt engineer : {len(prompts)}')
w(f'  Decision answers (multiple choice)      : {len(answers)} rounds')
w(f'  Terminal commands run by the human      : {len(cmds)}')
w(f'  Replies from the product engineer       : {len(claude)}')
w(f'  Actions taken by the product engineer   : {len(tools)} (file writes, commands, browser checks, agents)')
w(f'  Subagents dispatched                    : {len(subs)}')
w('')
rule(); w('1. TIME LOG BY PHASE (IST)'); rule()
PH = [
 ('17:36:49','18:02:38','Idea and research',
  'Asked whether tabla music can be generated locally peer-to-peer, then widened it to a camera that\n'
  'reads hand movement and drives an orchestra with live SVG visuals, built to go viral. Claude\n'
  'researched existing webcam music demos (Gesture Synth, Semi-Conductor, others) and laid out three\n'
  'approaches by 17:38, then waited for the go-ahead until 18:02.'),
 ('18:02:38','18:11:58','Design spec and decisions',
  'Chose "Browser app". Claude wrote docs/superpowers/specs/2026-12-06-gesture-orchestra-design.md,\n'
  'a builder-check subagent read it, and two rounds of questions settled: demo soon, one person\n'
  'full body, two modes (free Jam and Play-along), CC0 recorded samples allowed.'),
 ('18:11:58','18:21:20','Visual design and build plan',
  'Asked for a Fable 5.2 design subagent and rich Indian art-form visuals. Claude started the\n'
  'visual designer (docs/design/), wrote the 14-task plan docs/superpowers/plans/2026-12-06-airtaal.md,\n'
  'switched the renderer to Three.js and assigned skills and roles to the agent team.'),
 ('18:21:20','18:36:55','Build Tasks 1-3 with a subagent team',
  'Subagent-driven development: implementer + reviewer per task. Scaffold, tala math and\n'
  'lookahead scheduler, tabla/tanpura voices and mixer. 5 commits.'),
 ('18:36:55','18:46:18','Stop, collect docs, push to GitHub',
  'Stopped running agents, moved all docs under docs/, pushed and fast-forwarded main.\n'
  'Fixed the human\'s clone attempts (DNS blip, wrong folder); fresh clone passes all 39 tests.'),
 ('18:46:18','18:51:43','Auto mode and the 5-minute demo',
  'Resumed on auto mode. With "5 min only", Claude wrote the playable air-tabla demo itself\n'
  '(hand tracking, tala ring, recording) instead of waiting on agents. Commit 253e647.'),
 ('18:51:43','19:04:39','Two product engineers in parallel',
  'main: Task 3 review fixes, finished visual design docs, Task 4 camera + pose/hand tracking.\n'
  'fork: Vercel deploy (live 18:55), Pichwai stage with person cut-out, real instrument art,\n'
  'dhol, manjira, shehnai, tanpura, play-along mode, touch play, music starts on first hit.\n'
  'The two sessions split file ownership by message to avoid clobbering each other.'),
 ('19:04:37','19:09:00','Pitch, submission, next round',
  'side: explained the project, rewrote the pitch around "jam in the air, post the reel"\n'
  '(48313c3) and drafted the submission form answers. fork: told to act as senior smart product\n'
  'engineer: real recorded instruments, accurate motion capture, reels, a recordings dashboard.'),
]
for s, e, name, desc in PH:
    a = datetime.strptime(s, '%H:%M:%S'); b = datetime.strptime(e, '%H:%M:%S')
    m = int((b - a).total_seconds() // 60)
    w(f'{s[:5]} - {e[:5]}  ({m:>2} min)  {name}')
    for line in desc.split('\n'):
        w('                       ' + line)
    w('')
rule(); w('2. EVERY PROMPT, IN ORDER (exact send time)'); rule()
for ts, br, k, txt in ev:
    if k not in ('PROMPT', 'CMD', 'ANSWER'): continue
    label = {'PROMPT': 'prompt', 'CMD': 'terminal', 'ANSWER': 'answers'}[k]
    w(f'{t(ts).strftime("%H:%M:%S")} [{br.lower():4}] {label}')
    body = txt if k != 'PROMPT' or len(txt) < 1500 else txt[:1500] + ' [...]'
    for line in body.split('\n'):
        w('    ' + line)
    w('')
rule(); w('3. SUBAGENT ROSTER (dispatched by the product engineer)'); rule()
w(f'{"start":5}  {"end":5}  {"min":>3}  {"model":16} {"status":9} task')
for s in subs:
    a, b = t(s['start']), t(s['end'])
    st = 'done' if s['finished'] else 'stopped' if b.strftime('%H:%M') < '18:51' else 'running'
    w(f'{a.strftime("%H:%M")}  {b.strftime("%H:%M")}  {int((b-a).total_seconds()//60):>3}  {s["model"]:16} {st:9} {s["desc"]}')
w('')
rule(); w('4. OUTPUT: COMMITS (IST)'); rule()
log = subprocess.run(['git', '-C', REPO, 'log', '--all', '--reverse', '--date=format:%H:%M:%S', '--pretty=%ad  %h  %s'],
                     capture_output=True, text=True).stdout
w(log.rstrip()); w('')
w('Other outputs: design spec, build plan, visual design spec + mockups + SVG art (docs/),')
w('live deploy at https://music-orchestra-team.vercel.app, README product pitch.')
w('')
rule(); w('5. FULL CONVERSATION (all three Claude sessions merged on one clock)'); rule()
w('Format: [time | session] speaker. Product engineer actions between replies are folded into')
w('"... N action(s)" lines. Tool output is left out; it is in 01-raw-export.txt where relevant.')
body = open(sys.argv[2]).read()
W.append(body)
open(sys.argv[1], 'w').write('\n'.join(W).replace('—', '-') + '\n')
