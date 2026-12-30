"""Summarize a complete set of alternating runs. No timing pass/fail thresholds."""
import json
from pathlib import Path
from statistics import median

runs = {}
for line in Path(__file__).with_name('results.jsonl').read_text().splitlines():
    row = json.loads(line)
    key = (row['width'], row['variant'], row['pair'])
    data = runs.setdefault(key, {})
    if 'marks' in row:
        marks = dict(row['marks'])
        taps = [t for name, t in row['marks'] if name == 'tap']
        assert len(taps) == 3, row
        data['route DOM'] = marks['choices'] - taps[0]
        data['choice wait'] = taps[1] - marks['choices']
        data['suggestion DOM'] = marks['usable'] - taps[1]
        if 'read' in marks:
            data['before read'] = marks['read'] - marks['select']
            data['history'] = marks['readEnd'] - marks['read']
            data['after read'] = marks['usable'] - marks['readEnd']
    else:
        assert row['task'] not in data, key
        data[row['task']] = row['ms']
        data[row['task']+' actions'] = row['actions']
for width in ['390', '1366']:
    print(width, 'base, candidate, paired delta')
    pairs = [(runs[width,'base',str(i)], runs[width,'candidate',str(i)]) for i in range(1,3)]
    for task in pairs[0][0]:
        a, b = zip(*[(x[task],y[task]) for x,y in pairs])
        print(task, median(a), median(b), median(y-x for x,y in zip(a,b)))
