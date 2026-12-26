"""Writes ../20-operation-catalog.md from the data files beside this script.

Run:    python3 docs/design/catalog/gen20.py
Check:  python3 docs/design/catalog/gen20.py --check   (writes nothing)
See README.md in this folder.
"""
import collections, os, re, sys
G = os.path.dirname(os.path.abspath(__file__)) + os.sep
OUT = os.path.normpath(os.path.join(G, '..', '20-operation-catalog.md'))
EFF = {'R': 'READ', 'W': 'WRITE', 'D': 'DANGER'}
REL = {'n': '`none`', 'c': '`confirm`', 'p': '`person`', 's': '`confirm` or `person`'}
WHY = ['credential', 'secret', 'runner', 'login', 'member', 'handoff', 'approval', 'guard', 'alone', 'viewas', 'page']

def load(path):
    groups, cur = [], None
    for line in open(path):
        line = line.rstrip('\n')
        if not line or line.startswith('# '):
            continue
        if line.startswith('## '):
            name, covers = line[3:].split('|', 1)
            cur = {'name': name, 'covers': covers, 'ops': []}
            groups.append(cur)
            continue
        p = line.split('|')
        assert len(p) == 7, line
        name, e, r, a, role, screen, sentence = p
        assert name.split('.')[0] == cur['name'], line
        assert e in EFF and r in REL, line
        assert (e == 'D') == (r in 'cps'), line   # release follows effect
        never = None
        if a != 'y':
            _, nscreen, why = a.split(':')
            assert why in WHY, line
            never = (nscreen, why)
        cur['ops'].append(dict(name=name, e=e, r=r, never=never, role=role, screen=screen, sentence=sentence))
    return groups

def tables(groups, level):
    out = []
    for g in groups:
        out.append(f"{'#' * level} `{g['name']}`\n")
        out.append(g['covers'] + '.\n')
        out.append('| Operation | Effect | Release | Agents | Lowest role | Seen on | One sentence |')
        out.append('|---|---|---|---|---|---|---|')
        for o in g['ops']:
            ag = 'yes' if not o['never'] else f"never: {o['never'][0]}"
            scr = o['screen'] if ' ' in o['screen'] else f"`{o['screen']}`"
            out.append(f"| `{o['name']}` | `{EFF[o['e']]}` | {REL[o['r']]} | {ag} | {o['role']} | {scr} | {o['sentence']} |")
        out.append('')
    return '\n'.join(out)

def counts(groups):
    c = collections.Counter()
    for g in groups:
        for o in g['ops']:
            c[(o['e'], o['r'])] += 1
            if o['never']:
                c['never'] += 1
            else:
                # The level an agent login needs (chapter 20 §1). A `never` line opens at no level.
                c['open'] += 1
                if o['e'] == 'R':
                    c['read_only'] += 1
                elif o['role'] in ('Admin', 'Owner'):
                    c['administer'] += 1
                else:
                    c['operate'] += 1
            c['all'] += 1
    return c

main = load(G + 'ops_main.txt')
admin = load(G + 'ops_admin.txt')
cm, ca = counts(main), counts(admin)

def crow(label, key):
    return f"| {label} | {cm[key]} | {ca[key]} | {cm[key] + ca[key]} |"

count_table = '\n'.join([
    '| Effect and release | Main registry | Admin registry | Both |',
    '|---|---|---|---|',
    crow('`READ`, release `none`', ('R', 'n')),
    crow('`WRITE`, release `none`', ('W', 'n')),
    crow('`DANGER`, release `confirm`', ('D', 'c')),
    crow('`DANGER`, release `person`', ('D', 'p')),
    crow('`DANGER`, release `confirm` or `person` by the state of the record', ('D', 's')),
    crow('**All lines**', 'all'),
    crow('Of these, `agents: never`', 'never'),
    crow('Of these, open to an agent', 'open'),
    crow('Open to an agent login at Read only', 'read_only'),
    f"| Added at Operate (main server only) | {cm['operate']} | | {cm['operate']} |",
    f"| Added at Administer | {cm['administer']} | {ca['operate'] + ca['administer']} | {cm['administer'] + ca['operate'] + ca['administer']} |",
    f"| Groups | {len(main)} | {len(admin)} | {len(main) + len(admin)} |",
])

def never_lines(groups, why):
    return ', '.join(f"`{o['name']}`" for g in groups for o in g['ops'] if o['never'] and o['never'][1] == why)

names_main = [o['name'] for g in main for o in g['ops']]
names_admin = [o['name'] for g in admin for o in g['ops']]
assert len(names_main) == len(set(names_main)), [n for n, k in collections.Counter(names_main).items() if k > 1]
assert len(names_admin) == len(set(names_admin))
if sys.argv[1:] != ['--check']:
    open(G + 'names_main.txt', 'w').write('\n'.join(names_main) + '\n')
    open(G + 'names_admin.txt', 'w').write('\n'.join(names_admin) + '\n')

person_lines = ', '.join(f"`{o['name']}`" for g in main for o in g['ops'] if o['r'] == 'p')
person_admin = ', '.join(f"`{o['name']}`" for g in admin for o in g['ops'] if o['r'] == 'p')
# The `person` lines that can answer `released` under a standing approval say so in their sentence.
standing = [o['name'] for g in main for o in g['ops'] if o['r'] == 'p' and '`released_under`' in o['sentence']]
waiting = [o['name'] for g in main for o in g['ops'] if o['r'] == 'p' and '`released_under`' not in o['sentence']]
assert all('`released_under`' not in o['sentence'] for g in admin for o in g['ops'])

tpl = open(G + 'tpl20.md').read()
rep = {
    '{{MAIN_TABLES}}': tables(main, 3),
    '{{ADMIN_TABLES}}': tables(admin, 3),
    '{{COUNT_TABLE}}': count_table,
    '{{N_MAIN}}': str(cm['all']), '{{N_ADMIN}}': str(ca['all']), '{{N_ALL}}': str(cm['all'] + ca['all']),
    '{{G_MAIN}}': str(len(main)), '{{G_ADMIN}}': str(len(admin)),
    '{{NEVER_MAIN}}': str(cm['never']), '{{NEVER_ADMIN}}': str(ca['never']),
    '{{PERSON_MAIN}}': person_lines, '{{PERSON_ADMIN}}': person_admin,
    '{{N_PERSON_MAIN}}': str(cm[('D', 'p')]),
    '{{N_STANDING}}': str(len(standing)), '{{STANDING_LINES}}': ', '.join(f"`{n}`" for n in standing),
    '{{N_WAITING}}': str(len(waiting)), '{{WAITING_LINES}}': ', '.join(f"`{n}`" for n in waiting),
    '{{OPEN_MAIN}}': str(cm['open']), '{{OPEN_ADMIN}}': str(ca['open']),
}
for why in WHY:
    rep['{{NEVER_M_%s}}' % why] = never_lines(main, why)
    rep['{{NEVER_A_%s}}' % why] = never_lines(admin, why)
for k, v in rep.items():
    tpl = tpl.replace(k, v)
left = re.findall(r'\{\{[A-Za-z_]+\}\}', tpl)
assert not left, left
if sys.argv[1:] == ['--check']:
    # Has someone edited the chapter by hand? Show what a run would undo, and write nothing.
    import difflib
    now = open(OUT).read()
    if now == tpl:
        print('The chapter matches the data.')
        sys.exit(0)
    sys.stdout.writelines(difflib.unified_diff(
        tpl.splitlines(True), now.splitlines(True), 'generated', '20-operation-catalog.md', n=0))
    sys.exit(1)
open(sys.argv[1] if len(sys.argv) > 1 else OUT, 'w').write(tpl)
print(cm, ca, sep='\n')
