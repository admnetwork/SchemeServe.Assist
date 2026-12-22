#!/usr/bin/env python3
"""Mirror local specs and plans to Favro. Python standard library only.

The local files are the record. Favro shows them to the team. This tool reads
Favro credentials from KDE Wallet, creates or updates one card for each spec
file, and one child card for each "#### Task N:" section of a plan file, where N
is a number with an optional letter, such as 10 or 10b.
A map file records the card of each local key, so a second run updates the
same cards and creates no duplicate.

Settings come from the "favro" object in .agent/harness.config.json:

    "favro": {
      "parentCard": "Sch-1234",          # new top-level cards nest under it
      "cardLinkPrefix": "Sch",           # the org's card prefix, for web links
      "namePrefix": "[Project] ",        # optional, put before each card name
      "specsRoot": "docs/specs",         # keys are relative to this folder
      "map": "docs/favro-map.json",
      "folderColumns": {"doing": "Doing", "done": "Done"},   # optional
      "todoColumn": "To do", "doneColumn": "Done",
      "wallet": {"name": "kdewallet", "folder": "Passwords", "namespace": "favro"}
    }

Commands (run from the project root):

    favro.py check                         credentials, parent card, columns
    favro.py sync FILE... [--parent REF] [--apply]
    favro.py move REF COLUMN               REF: map key, file path, Sch-N or cardId
    favro.py comment REF TEXT
    favro.py show REF [--children]

sync is a dry run unless --apply is given. A plan may set "cardLabel: S4" in its
frontmatter. Its task cards are then named "S4 T1: <title>".
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

CONFIG = Path('.agent/harness.config.json')
MARKER = 'Local source: '
API = 'https://favro.com/api/v1/'


class Error(Exception):
    pass


# ---------------------------------------------------------------- settings

def settings():
    try:
        cfg = json.loads(CONFIG.read_text())
    except (OSError, ValueError):
        raise Error('Run from the project root. .agent/harness.config.json is missing or not JSON.') from None
    s = dict(cfg.get('favro') or {})
    s.setdefault('specsRoot', 'docs/specs')
    s.setdefault('map', 'docs/favro-map.json')
    s.setdefault('namePrefix', '')
    s.setdefault('cardLinkPrefix', 'Sch')
    s.setdefault('folderColumns', {})
    s.setdefault('todoColumn', 'To do')
    s.setdefault('doneColumn', 'Done')
    w = dict(s.get('wallet') or {})
    w.setdefault('name', 'kdewallet')
    w.setdefault('folder', 'Passwords')
    w.setdefault('namespace', 'favro')
    s['wallet'] = w
    return s


def wallet_get(w, key):
    args = ['kwallet-query', '-f', w['folder'], '-r', w['namespace'] + '/' + key, w['name']]
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        raise Error('KDE Wallet is not available, or the unlock timed out. Run from the KDE desktop session.') from None
    value = p.stdout.removesuffix('\n')
    if p.returncode or not value:
        raise Error('Wallet value missing or locked: %s/%s in folder %s.' % (w['namespace'], key, w['folder']))
    return value


# ---------------------------------------------------------------- transport

class Favro:
    def __init__(self, get):
        auth = base64.b64encode((get('FAVRO_USER_EMAIL') + ':' + get('FAVRO_API_TOKEN')).encode()).decode()
        self.org = get('FAVRO_ORG_ID')
        self.headers = {'Authorization': 'Basic ' + auth, 'organizationId': self.org,
                        'User-Agent': 'harness-favro/0.1', 'Accept': 'application/json'}

    def request(self, path, params=None, method='GET', body=None):
        url = API + path + ('?' + urllib.parse.urlencode(params) if params else '')
        headers = dict(self.headers)
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers['Content-Type'] = 'application/json'
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                for k, v in r.headers.items():
                    if k.lower() == 'x-favro-backend-identifier':
                        self.headers['X-Favro-Backend-Identifier'] = v
                raw = r.read()
        except urllib.error.HTTPError as e:
            detail = e.read().decode('utf-8', 'replace')[:300] if e.code in (400, 404, 422) else ''
            raise Error('HTTP %s from Favro for %s %s. %s' % (e.code, method, path, detail)) from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise Error('Network request to Favro failed. A write may have completed. Check the board before a second run.') from None
        return json.loads(raw) if raw else {}

    def pages(self, path, params=None):
        params, out = dict(params or {}), []
        for page in range(1000):
            data = self.request(path, params)
            out.extend(data.get('entities', []))
            if int(data.get('page', page)) + 1 >= int(data.get('pages', 1)):
                return out
            params.update(page=page + 1, requestId=data['requestId'])
        raise Error('Favro pagination limit exceeded.')

    def card(self, ref):
        m = re.match(r'^[A-Za-z]*-?(\d+)$', ref.strip())
        if m:
            found = self.pages('cards', {'cardSequentialId': int(m[1]), 'descriptionFormat': 'markdown'})
        else:
            data = self.request('cards/' + urllib.parse.quote(ref, safe=''), {'descriptionFormat': 'markdown'})
            found = [data.get('entity', data)] if data else []
        found = [c for c in found if c.get('cardId')]
        if len(found) != 1:
            raise Error('Card %s did not resolve to exactly one card (%d found). Pass its cardId.' % (ref, len(found)))
        return found[0]


def link(s, seq):
    return 'https://favro.com/organization/%s?card=%s-%s' % (s['_org'], s['cardLinkPrefix'], seq)


# ---------------------------------------------------------------- local files

def frontmatter(text):
    meta = {}
    m = re.match(r'^---\n(.*?)\n---\n', text, re.S)
    if m:
        for line in m[1].splitlines():
            k, _, v = line.partition(':')
            meta[k.strip()] = v.strip().strip('"')
        text = text[m.end():]
    return meta, text.strip()


def tasks(text):
    out = []
    for m in re.finditer(r'^#### Task (\d+[a-z]?): (.+)$', text, re.M):
        rest = text[m.end():]
        end = re.search(r'^#{1,4} ', rest, re.M)
        body = (rest[:end.start()] if end else rest).strip()
        deps = re.search(r'^\*\*Dependencies:\*\*(.*)$', body, re.M)
        out.append({'n': m[1], 'title': m[2].strip(), 'body': body,
                    'done': bool(re.search(r'^Status: done', body, re.M)),
                    'deps': re.findall(r'Task (\d+[a-z]?)\b', deps[1]) if deps else []})
    return out


def folder_of(s, path):
    try:
        rel = Path(path).resolve().relative_to(Path(s['specsRoot']).resolve())
    except ValueError:
        return ''
    return rel.parts[0] if len(rel.parts) > 1 else ''


def digest(*parts):
    return hashlib.sha256('\x00'.join(parts).encode()).hexdigest()[:16]


def plan_nodes(s, path, parent):
    """The cards that one local file needs: a spec card, or one card per task."""
    text = Path(path).read_text()
    meta, body = frontmatter(text)
    name = Path(path).name
    found = tasks(body)
    folder = folder_of(s, path)
    if found:
        done_plan = s['folderColumns'].get(folder) == s['doneColumn']
        label = meta.get('cardLabel', '').strip()
        label = label + ' ' if label else ''
        return [{'key': 'task:%s#%s' % (name, t['n']), 'parent': parent,
                 'name': s['namePrefix'] + label + 'T%s: %s' % (t['n'], t['title']),
                 'desc': t['body'], 'path': path,
                 'column': s['doneColumn'] if (t['done'] or done_plan) else None,
                 'deps': ['task:%s#%s' % (name, d) for d in t['deps']]} for t in found]
    title = meta.get('title') or (re.search(r'^# (.+)$', body, re.M) or [None, name])[1]
    return [{'key': 'spec:' + name, 'parent': parent, 'name': s['namePrefix'] + title,
             'desc': body, 'path': path, 'column': s['folderColumns'].get(folder), 'deps': []}]


def spec_key_for_plan(path):
    name = Path(path).name
    return 'spec:' + re.sub(r'-plan\.md$', '.md', name) if name.endswith('-plan.md') else None


# ---------------------------------------------------------------- commands

def load_map(s):
    p = Path(s['map'])
    return json.loads(p.read_text()) if p.exists() else {}


def save_map(s, m):
    Path(s['map']).write_text(json.dumps(m, indent=1, sort_keys=True) + '\n')


def connect(s):
    f = Favro(lambda k: wallet_get(s['wallet'], k))
    s['_org'] = f.org
    return f


def resolve(f, s, m, ref):
    key = ref
    if Path(ref).exists():
        key = 'spec:' + Path(ref).name
    if key in m:
        return f.card(m[key]['cardId']), key
    return f.card(ref), None


def columns(f, widget):
    return {c['name'].lower(): c['columnId'] for c in f.pages('columns', {'widgetCommonId': widget})}


def cmd_check(s, args):
    f = connect(s)
    if not s.get('parentCard'):
        raise Error('Set favro.parentCard in .agent/harness.config.json.')
    p = f.card(s['parentCard'])
    cols = f.pages('columns', {'widgetCommonId': p['widgetCommonId']})
    print('Credentials: ok (no values shown).')
    print('Parent: Sch-%s %s' % (p.get('sequentialId'), p.get('name')))
    print('Columns: ' + ', '.join(c['name'] for c in cols))
    print('Map: %s (%d cards)' % (s['map'], len(load_map(s))))


def cmd_sync(s, args):
    m = load_map(s)
    nodes = []
    for path in args.files:
        parent = args.parent
        if parent is None:
            parent = spec_key_for_plan(path) if spec_key_for_plan(path) in m else None
        nodes += plan_nodes(s, path, parent)
    for n in nodes:
        n['hash'] = digest(n['name'], n['desc'])
        n['desc'] += '\n\n---\n\nLocal doc: `%s`\n\n%s%s' % (n['path'], MARKER, n['key'])
        old = m.get(n['key'])
        n['action'] = 'create' if not old else ('update' if old.get('hash') != n['hash'] or (n['column'] and old.get('column') != n['column']) else 'same')
    if not args.apply:
        for n in nodes:
            print('%-6s %s%s' % (n['action'], n['name'], '  [%s]' % n['column'] if n['column'] else ''))
        print('Dry run. %d to create, %d to update. Add --apply to write.' % (
            sum(n['action'] == 'create' for n in nodes), sum(n['action'] == 'update' for n in nodes)))
        return
    f = connect(s)
    root = f.card(s['parentCard'])
    widget = root['widgetCommonId']
    cols = columns(f, widget)

    def column_id(name):
        if name and name.lower() not in cols:
            raise Error('Column "%s" is not on the board. Columns: %s' % (name, ', '.join(cols)))
        return cols[name.lower()] if name else None

    board = None
    for n in nodes:
        if n['action'] == 'same':
            continue
        if n['parent'] and n['parent'] not in m:
            if Path(n['parent']).exists() or n['parent'].startswith(('spec:', 'task:')):
                raise Error('Parent %s has no card yet. Sync it first.' % n['parent'])
        parent_id = (m[n['parent']]['cardId'] if n['parent'] in m else f.card(n['parent'])['cardId']) if n['parent'] else root['cardId']
        if n['action'] == 'create':
            if board is None:
                board = f.pages('cards', {'widgetCommonId': widget, 'descriptionFormat': 'markdown'})
            hit = [c for c in board if (MARKER + n['key']) in (c.get('detailedDescription') or '').replace('\\', '')]
            if hit:
                card, verb = hit[0], 'Found'
            else:
                body = {'widgetCommonId': widget, 'parentCardId': parent_id, 'name': n['name'],
                        'detailedDescription': n['desc'],
                        'columnId': column_id(n['column'] or s['todoColumn'])}
                data = f.request('cards', {'descriptionFormat': 'markdown'}, 'POST', body)
                card, verb = data.get('entity', data), 'Created'
                if not card.get('cardId'):
                    raise Error('Favro returned no cardId for %s. Check the board before a second run.' % n['key'])
        else:
            body = {'name': n['name'], 'detailedDescription': n['desc']}
            if n['column']:
                body.update(widgetCommonId=widget, columnId=column_id(n['column']), parentCardId=parent_id)
            data = f.request('cards/' + m[n['key']]['cardId'], {'descriptionFormat': 'markdown'}, 'PUT', body)
            card, verb = data.get('entity', data), 'Updated'
        m[n['key']] = {'cardId': card['cardId'], 'sequentialId': card.get('sequentialId'),
                       'url': link(s, card.get('sequentialId')), 'path': n['path'],
                       'hash': n['hash'], 'column': n['column'] or (m.get(n['key']) or {}).get('column'),
                       'deps': (m.get(n['key']) or {}).get('deps', [])}
        save_map(s, m)
        print('%s %s %s' % (verb, m[n['key']]['url'], n['name']))
        time.sleep(0.2)
    for n in nodes:
        missing = [d for d in n['deps'] if d in m and d not in m[n['key']].get('deps', [])]
        if not missing:
            continue
        body = {'dependencies': [{'cardId': m[d]['cardId'], 'isBefore': True} for d in missing]}
        try:
            f.request('cards/%s/dependencies' % m[n['key']]['cardId'], None, 'POST', body)
        except Error as e:
            print('Dependency link failed for %s: %s' % (n['key'], e), file=sys.stderr)
            continue
        m[n['key']]['deps'] = m[n['key']].get('deps', []) + missing
        save_map(s, m)


def cmd_move(s, args):
    f = connect(s)
    m = load_map(s)
    card, key = resolve(f, s, m, args.ref)
    cols = columns(f, card['widgetCommonId'])
    hits = [c for c in cols if c == args.column.lower()] or [c for c in cols if args.column.lower() in c]
    if len(hits) != 1:
        raise Error('Column "%s" matched %d columns. Columns: %s' % (args.column, len(hits), ', '.join(cols)))
    body = {'widgetCommonId': card['widgetCommonId'], 'columnId': cols[hits[0]]}
    if card.get('parentCardId'):
        body['parentCardId'] = card['parentCardId']
    f.request('cards/' + card['cardId'], None, 'PUT', body)
    if key:
        m[key]['column'] = hits[0]
        save_map(s, m)
    print('Moved Sch-%s to "%s".' % (card.get('sequentialId'), hits[0]))


def cmd_comment(s, args):
    f = connect(s)
    card, _ = resolve(f, s, load_map(s), args.ref)
    f.request('comments', None, 'POST', {'cardCommonId': card['cardCommonId'], 'comment': args.text})
    print('Commented on Sch-%s.' % card.get('sequentialId'))


def cmd_show(s, args):
    f = connect(s)
    m = load_map(s)
    card, key = resolve(f, s, m, args.ref)
    local = next((v['path'] for k, v in m.items() if v['cardId'] == card['cardId'] and v.get('path')), None)
    print('Card: Sch-%s %s' % (card.get('sequentialId'), card.get('name')))
    print('Link: ' + link(s, card.get('sequentialId')))
    print('Local doc: ' + (local or 'none. The card is the only copy.'))
    if args.children:
        by_id = {v['cardId']: k for k, v in m.items()}
        kids = [c for c in f.pages('cards', {'widgetCommonId': card['widgetCommonId']}) if c.get('parentCardId') == card['cardId']]
        for c in kids:
            print('  child Sch-%s %s (%s)' % (c.get('sequentialId'), c.get('name'), by_id.get(c['cardId'], 'not in map')))
    if not local:
        print('---')
        print(card.get('detailedDescription') or '')


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('check')
    p = sub.add_parser('sync')
    p.add_argument('files', nargs='+')
    p.add_argument('--parent', help='Map key, Sch-N, or cardId. Default: the spec card of a plan, else favro.parentCard.')
    p.add_argument('--apply', action='store_true')
    p = sub.add_parser('move')
    p.add_argument('ref')
    p.add_argument('column')
    p = sub.add_parser('comment')
    p.add_argument('ref')
    p.add_argument('text')
    p = sub.add_parser('show')
    p.add_argument('ref')
    p.add_argument('--children', action='store_true')
    args = ap.parse_args(argv)
    try:
        s = settings()
        {'check': cmd_check, 'sync': cmd_sync, 'move': cmd_move, 'comment': cmd_comment, 'show': cmd_show}[args.cmd](s, args)
    except Error as e:
        print('Error: %s' % e, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
