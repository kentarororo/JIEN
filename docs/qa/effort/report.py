"""Validate complete pairs and print the comparison. Python 3, no dependencies."""
import json
import sys
from pathlib import Path
from statistics import median

rows = [json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
pairs = ['1', '2', '3', '4']
tasks = list(dict.fromkeys(row['task'] for row in rows))
assert len(rows) == 72 and len(tasks) == 9
index = {(r['pair'], r['variant'], r['task']): r for r in rows}
assert len(index) == len(rows)
print('| Task | Main clicks + fields | Rehearsal clicks + fields | Characters each | Main ms | Rehearsal ms | Paired Δ ms |')
print('|---|---:|---:|---:|---:|---:|---:|')
for label, parts in [
    ('Setup', ['setup']),
    ('First log incl. setup', ['first breakfast including setup']),
    ('Latest breakfast', ['latest breakfast']),
    ('Earlier breakfast', ['breakfast after lunch']),
    ('Lunch from Today', ['open tray', 'hawker search through save']),
    ('Lunch search to save', ['hawker search through save']),
    ('19-set pull', ['pull']),
    ('Open prior exercise', ['open prior exercise']),
    ('Match first set', ['match prior set']),
    ('From Today through match', ['open prior exercise', 'match prior set']),
]:
    times = []
    effort = []
    for variant in ['main', 'rehearsal']:
        def counts(pair, key):
            return sum(index[pair, variant, part][key] for part in parts)
        per_run = {tuple(counts(pair, k) for k in ['taps','fields','chars','actions']) for pair in pairs}
        assert len(per_run) == 1
        clicks, fields, chars, actions = per_run.pop()
        assert clicks + fields == actions
        effort.append(f'{clicks} + {fields}')
        times.append([counts(pair, 'ms') for pair in pairs])
    assert sum(index['1','main',part]['chars'] for part in parts) == chars
    delta = median(b-a for a,b in zip(*times))
    print(f'| {label} | {effort[0]} | {effort[1]} | {chars} | {median(times[0]):g} | {median(times[1]):g} | {delta:+g} |')
