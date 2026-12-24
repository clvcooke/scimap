"""Build FY27 state and district JSON from the eight FY27 budget CSVs.

The legacy no-argument entry point writes src/data. For isolated builds use
preview_fy27.py, which supplies its own data directory and source snapshot.
"""
import csv
import json
import math
from collections import defaultdict
from pathlib import Path

from generate_fy27_budget_table_data import TERRITORY_FROM_DISTRICT, canonicalize_state_row

ROOT = Path(__file__).resolve().parents[1]
FILES = {'state': 'state_report_card_info_fy27.json', 'cong': 'report_card_info_fy27.json'}
FIPS_TO_STATE = {
    "01": "AL", "02": "AK", "04": "AZ", "05": "AR", "06": "CA",
    "08": "CO", "09": "CT", "10": "DE", "11": "DC", "12": "FL",
    "13": "GA", "15": "HI", "16": "ID", "17": "IL", "18": "IN",
    "19": "IA", "20": "KS", "21": "KY", "22": "LA", "23": "ME",
    "24": "MD", "25": "MA", "26": "MI", "27": "MN", "28": "MS",
    "29": "MO", "30": "MT", "31": "NE", "32": "NV", "33": "NH",
    "34": "NJ", "35": "NM", "36": "NY", "37": "NC", "38": "ND",
    "39": "OH", "40": "OK", "41": "OR", "42": "PA", "44": "RI",
    "45": "SC", "46": "SD", "47": "TN", "48": "TX", "49": "UT",
    "50": "VT", "51": "VA", "53": "WA", "54": "WV", "55": "WI",
    "56": "WY", "60": "AS", "66": "GU", "69": "MP", "72": "PR",
    "78": "VI",
}


def geoid_to_key(value):
    code = str(value).zfill(4)
    if len(code) != 4 or not code.isdigit() or code[:2] not in FIPS_TO_STATE:
        raise ValueError(f'Invalid district GEOID: {value}')
    return f'{FIPS_TO_STATE[code[:2]]}-{code[2:]}'


def sources(nih, nsf):
    for level in FILES:
        yield level, 'NIH', nih / f'NIH_budget27_{level}.csv', nih / f'top5inst_budg27_{level}.csv'
        yield level, 'NSF', nsf / f'NSF_budget27_{level}.csv', nsf / f'NSF_budget27_{level}_top5inst.csv'


def losses(row, agency):
    values = {f'budg_{agency}_cuts_{metric}_loss': float(row[f'{column}_budg_{agency}_cuts'])
              for metric, column in [('econ', 'econ'), ('job', 'jobs')]}
    if not all(map(math.isfinite, values.values())):
        raise ValueError(f'Non-finite {agency} losses')
    return values


def build(data, inputs):
    # Keep only geometry from the existing FY27 cards. Do not infer eligibility
    # from an old Congress, or use old values when a source row is missing.
    state_names = {r['id']: r['name'] for r in json.loads((data / 'table_fy27_states.json').read_text())}
    state_codes = {name: code for code, name in state_names.items()}
    geometry = {level: json.loads((data / name).read_text()) for level, name in FILES.items()}
    records = defaultdict(dict)
    issues = defaultdict(list)
    for level, agency, totals, institutions in inputs:
        def key_for(row):
            if level == 'cong':
                key = geoid_to_key(row['GEOID'])
            else:
                key = row.get('state') or state_codes[row['state_name']]
                if row.get('GEOID') and geoid_to_key(row['GEOID'])[:2] != key:
                    issues[key].append(f'{agency} GEOID state mismatch')
                    return None
            code = key[:2]
            if row.get('state', code) != code:
                issues[key].append(f'{agency} state code mismatch')
                return None
            if not (state_names.get(code) or '').strip():
                issues[key].append('missing map state name')
                return None
            if row.get('state_name') and row['state_name'] != state_names[code]:
                issues[key].append(f'{agency} state name mismatch')
                return None
            return key

        with totals.open(encoding='utf-8-sig') as stream:
            for row in map(canonicalize_state_row, csv.DictReader(stream)):
                key = key_for(row)
                if key is None:
                    continue
                code = key[:2]
                card = records[key]
                if f'budg_{agency}_cuts_job_loss' in card:
                    issues[key].append(f'duplicate {agency} total')
                try:
                    card.update(losses(row, agency))
                except (TypeError, ValueError):
                    issues[key].append(f'invalid or missing {agency} loss')
                card.update(state_code=code, state=state_names[code])
                if level == 'cong':
                    card.update(GEOID=int(row['GEOID']), CD119FP=key[-2:])

        # Ranking is by economic loss after summing repeated institution names.
        buckets = defaultdict(dict)
        with institutions.open(encoding='utf-8-sig') as stream:
            for row in map(canonicalize_state_row, csv.DictReader(stream)):
                key = key_for(row)
                if key is None:
                    continue
                name = (row['org_name' if agency == 'NIH' else 'inst_name'] or '').strip()
                if not name or name == 'NA':
                    issues[key].append(f'missing {agency} institution name')
                    continue
                try:
                    values = losses(row, agency)
                except (TypeError, ValueError):
                    issues[key].append(f'invalid or missing {agency} institution loss')
                    continue
                entry = buckets[key].setdefault(name, {'org_name': name})
                for field, value in values.items():
                    entry[field] = entry.get(field, 0) + value
        for key, bucket in buckets.items():
            records[key][f'top_{agency.lower()}_impact'] = sorted(
                bucket.values(), key=lambda item: item[f'budg_{agency}_cuts_econ_loss'], reverse=True)[:3]

    output = {level: {} for level in FILES}
    for key, card in records.items():
        level = 'cong' if '-' in key else 'state'
        for agency in ('NIH', 'NSF'):
            if f'budg_{agency}_cuts_job_loss' not in card:
                issues[key].append(f'missing {agency} total')
            if not card.get(f'top_{agency.lower()}_impact'):
                issues[key].append(f'missing {agency} institutions')
        if key not in geometry[level]:
            issues[key].append('missing FY27 bounds')
        if key in issues:
            continue
        for field in ('state_bounds', 'district_bounds') if level == 'cong' else ('state_bounds',):
            card[field] = geometry[level][key][field]
        for metric in ('econ', 'job'):
            card[f'budg_total_cuts_{metric}_loss'] = sum(
                card[f'budg_{agency}_cuts_{metric}_loss'] for agency in ('NIH', 'NSF'))
        output[level][key] = card
    return output, issues


def write_cards(data, output):
    for level, filename in FILES.items():
        (data / filename).write_text(json.dumps(output[level], allow_nan=False))


def refresh(data, inputs):
    cards, errors = build(data, inputs)
    uncovered = {key for geoid, code, _ in TERRITORY_FROM_DISTRICT for key in (code, geoid_to_key(geoid))}
    for level, filename in FILES.items():
        existing = json.loads((data / filename).read_text()).keys()
        uncovered.difference_update(existing)
        for key in existing - cards[level].keys():
            errors[key].append('would remove existing card')
    blocking = {key: issues for key, issues in errors.items() if key not in uncovered}
    if blocking:
        raise SystemExit(blocking)
    write_cards(data, cards)


if __name__ == '__main__':
    folder = ROOT / 'data/2027'
    refresh(ROOT / 'src/data', sources(folder / 'FY2027 NIH Budget', folder / 'FY2027 NSF Budget'))
