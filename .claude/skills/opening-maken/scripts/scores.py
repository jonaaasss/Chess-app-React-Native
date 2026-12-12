# Prints a round's scores: the mean, per opening the total and criteria a-g,
# the chosen b-parts, and the notes that explain a lost point.
#   python3 -I .claude/skills/opening-maken/scripts/scores.py r33 [b13,b14,b15]
import json
import os
import sys

root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
run = sys.argv[1]
d = json.load(open(os.path.join(root, 'web-build', 'eval-runs', run, 'scores.json')))
print('mean', round(d['mean'], 3))
keys = sys.argv[2].split(',') if len(sys.argv) > 2 else ['b13', 'b14', 'b15']
words = ('green not', 'rule board', 'mostly', 'threat ')
for s in d['rows']:
    crit = ' '.join('%s %.2f' % (c, s[c]['score']) for c in 'abcdefg' if s[c]['score'] is not None)
    b = s['b']['parts']
    print(s['id'], round(s['total'], 3), '|', crit, '|', {k: (round(b[k], 2) if b.get(k) is not None else None) for k in keys})
    for c in 'abdg':
        for n in s[c]['notes']:
            if c != 'b' or any(x in n for x in words):
                if c == 'b' or 'starts wrong' in n or 'colour' in n or 'not playable' in n:
                    print('    ', c, n)
