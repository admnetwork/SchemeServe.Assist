#!/usr/bin/env python3
"""Create the Assist-only Favro cards: one card for each slice, and one for each Core request.

The harness tool `.agent/tools/favro.py` mirrors the specs and plans. This script adds
only the cards that the harness does not know about:

- `slice:<n>` from the slice order table in docs/rewrite-brief.md.
- `core:R<n>` from docs/core-issues/README.md and the brief's "Requests for Core".
- `core-group:<Service>`, one grouping card for each Core service, such as RulesApi.

Slice cards sit under the parent card. Core request cards sit under their service's
group card, and the group cards sit under the Core issues card (CORE_PARENT). The script
moves a Core request card that sits under any other card. A slice spec nests under
its slice card:

    python3 .agent/tools/favro.py sync docs/specs/doing/slice-5-x.md --parent slice:5 --apply

The local docs are the record. This script never edits or deletes a card.
Settings and credentials come from the `favro` object in .agent/harness.config.json.

    python3 tools/favro_sync.py            # dry run
    python3 tools/favro_sync.py --apply    # create the missing cards
"""
import argparse
import importlib.util
import json
import re
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / 'docs'
SPECS = DOCS / 'specs'
MARKER = 'Assist source: '
CORE_PARENT = 'Sch-9443'
# The requests that come from the brief name no service. Nic can correct these.
SERVICE_GUESS = {'R1': 'RulesApi', 'R4': 'EndorsementsApi', 'R5': 'QuoteApi',
                 'R6': 'RulesApi', 'R7': 'QuoteApi', 'R8': 'RulesApi'}


def harness_tool():
    path = ROOT / '.agent' / 'tools' / 'favro.py'
    if not path.exists():
        raise SystemExit('.agent/tools/favro.py is missing. Run upgrade-harness first.')
    spec = importlib.util.spec_from_file_location('harness_favro', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def table_rows(text):
    rows = [[c.strip() for c in line.strip('|').split('|')]
            for line in text.splitlines() if line.startswith('|') and not line.startswith('|---')]
    return rows[1:]


def section(text, heading):
    m = re.search(r'^(#+) ' + re.escape(heading) + r'\s*$', text, re.M)
    if not m:
        return ''
    rest = text[m.end():]
    end = re.search(r'^#{1,%d} ' % len(m[1]), rest, re.M)
    return rest[:end.start()] if end else rest


def footer(key, path):
    return '\n\n---\n\nLocal doc: `' + path + '`\n\n' + MARKER + key


def nodes(fm):
    out = []
    brief = (DOCS / 'rewrite-brief.md').read_text()
    for row in table_rows(section(brief, 'Slice order')):
        m = re.match(r'(\d+[a-z]?|Maybe)\.\s*(.+)', row[0])
        if not m or m[2] == 'None':
            continue
        no, title = m[1], m[2]
        specs = [p for p in SPECS.glob('*/slice-%s-*.md' % no) if not p.name.endswith('-plan.md')]
        folder = specs[0].parent.name if specs else ''
        state = {'done': 'Done', 'doing': 'Doing'}.get(folder, 'To do')
        name = '[Assist] Slice %s: %s' % (no, title) if no != 'Maybe' else '[Assist] Maybe: ' + title
        out.append(dict(key='slice:' + no, name=name, column=state,
                        desc='**Outcome**\n\n%s\n\n**Why here**\n\n%s' % (row[1], row[2])
                        + footer('slice:' + no, 'docs/rewrite-brief.md#slice-order')))
    issues = {}
    for p in sorted((DOCS / 'core-issues').glob('r*.md')):
        meta, body = fm.frontmatter(p.read_text())
        issues[re.match(r'r(\d+)', p.name)[1]] = (meta, body, 'docs/core-issues/' + p.name)
    brief_rows = {r[0]: r for r in table_rows(section(brief, 'Requests for Core'))}
    for row in table_rows((DOCS / 'core-issues' / 'README.md').read_text()):
        rid, change, status = row[0], row[1], row[3]
        if not re.match(r'R\d+$', rid):
            continue
        key = 'core:' + rid
        column = 'Done' if status.lower().startswith('done') else 'To do'
        if rid[1:] in issues:
            meta, body, path = issues[rid[1:]]
            name, desc = '[Assist] ' + meta.get('title', rid), body
            named = re.findall(r'SchemeServe\.(\w+Api)\b', body)
            service = min(named, key=lambda x: (-named.count(x), named.index(x))) if named else SERVICE_GUESS.get(rid, 'Unsorted')
        else:
            b = brief_rows.get(rid, [rid, change, ''])
            name = '[Assist] %s: %s' % (rid, change.rstrip('.'))
            desc = b[1] + '\n\n**Unlocks**\n\n' + b[2]
            path = 'docs/rewrite-brief.md#requests-for-core'
            service = SERVICE_GUESS.get(rid, 'Unsorted')
        group = 'core-group:' + service
        if group not in [n['key'] for n in out]:
            out.append(dict(key=group, name='[Core] ' + service, column='To do', parent=CORE_PARENT,
                            desc='Core requests from Assist for %s.' % service + footer(group, 'docs/core-issues/README.md')))
        out.append(dict(key=key, name=name, column=column, parent=group, desc=desc + footer(key, path)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--apply', action='store_true')
    args = ap.parse_args()
    fm = harness_tool()
    s = fm.settings()
    saved = fm.load_map(s)
    tree = nodes(fm)
    todo = [n for n in tree if n['key'] not in saved]
    moves = [n for n in tree if n['key'] in saved and n.get('parent', s['parentCard']) != saved[n['key']].get('parent', s['parentCard'])]
    for n in todo:
        print('create [%s] %s  (under %s)' % (n['column'], n['name'], n.get('parent', s['parentCard'])))
    for n in moves:
        print('move   %s  (to %s)' % (n['name'], n['parent']))
    print('%d to create, %d to move.%s' % (len(todo), len(moves), '' if args.apply else ' Dry run. Add --apply to write.'))
    if not args.apply or not (todo or moves):
        return
    f = fm.connect(s)
    root = f.card(s['parentCard'])
    cols = fm.columns(f, root['widgetCommonId'])
    refs = {}

    def parent_id(ref):
        if ref in saved:
            return saved[ref]['cardId']
        if ref not in refs:
            refs[ref] = f.card(ref)['cardId']
        return refs[ref]

    for n in todo:
        body = {'widgetCommonId': root['widgetCommonId'], 'parentCardId': parent_id(n.get('parent', s['parentCard'])),
                'name': n['name'], 'detailedDescription': n['desc'], 'columnId': cols[n['column'].lower()]}
        data = f.request('cards', {'descriptionFormat': 'markdown'}, 'POST', body)
        card = data.get('entity', data)
        if not card.get('cardId'):
            raise SystemExit('No cardId returned for %s. Check the board before a second run.' % n['key'])
        saved[n['key']] = {'cardId': card['cardId'], 'sequentialId': card.get('sequentialId'),
                           'url': fm.link(s, card.get('sequentialId')), 'parent': n.get('parent', s['parentCard'])}
        fm.save_map(s, saved)
        print('Created %s %s' % (saved[n['key']]['url'], n['name']))
        time.sleep(0.2)

    for n in moves:
        card = f.card(saved[n['key']]['cardId'])
        f.request('cards/' + card['cardId'], None, 'PUT', {'widgetCommonId': root['widgetCommonId'],
                  'columnId': card['columnId'], 'parentCardId': parent_id(n['parent'])})
        saved[n['key']]['parent'] = n['parent']
        fm.save_map(s, saved)
        print('Moved %s to %s' % (saved[n['key']]['url'], n['parent']))

if __name__ == '__main__':
    main()
