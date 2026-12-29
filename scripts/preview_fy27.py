"""Build and audit an isolated FY27 site and local PNGs. Never publish."""
import argparse
import asyncio
import csv
import hashlib
import json
import math
import re
import shutil
import subprocess
import tempfile
import threading
from collections import defaultdict
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from generate_fy27_budget_table_data import canonicalize_state_row
from generate_report_card_fy27 import FIPS_TO_STATE, ROOT, geoid_to_key, main as generate_cards

FILES = {'state': 'state_report_card_info_fy27.json', 'cong': 'report_card_info_fy27.json'}
BOUNDS = 'report_card_info_fy26.json'


def sources(folder):
    for level in FILES:
        yield level, 'NIH', folder / f'NIH_budget27_{level}.csv', folder / f'top5inst_budg27_{level}.csv'
        yield level, 'NSF', folder / f'NSF_budget27_{level}.csv', folder / f'NSF_budget27_{level}_top5inst.csv'


def district_key(value):
    if not value.isdigit() or len(value) > 4 or not (key := geoid_to_key(value)):
        raise ValueError(f'Invalid district GEOID: {value}')
    return key


def valid_institution_name(name):
    return isinstance(name, str) and name.strip() not in ('', 'NA')


def validated_rows(reader, level, agency, is_total, names, codes, totals, issues, attribution):
    for raw in reader:
        row = canonicalize_state_row(raw)
        if level == 'cong':
            key = district_key(row['GEOID'])
            if key == 'MP-98' and row.get('state') == 'NA' and not row.get('state_name'):
                row = {**row, 'state': 'MP'}
        else:
            key = row.get('state') or codes.get(row.get('state_name'))
            if not key:
                raise ValueError(f'Unresolved {agency} state: {row.get("state_name")}')
            if row.get('GEOID') and district_key(row['GEOID'])[:2] != key:
                issues[key].append(f'{agency} GEOID state mismatch')
                continue
        code = key[:2]
        needs_code = (level == 'state' and (is_total or agency == 'NSF')) or (is_total and agency == 'NIH')
        if (needs_code or 'state' in row) and row.get('state') != code:
            issues[key].append(f'{agency} state code mismatch')
            continue
        needs_name = agency == 'NIH' and (level == 'state' or is_total)
        if (needs_name or row.get('state_name')) and row.get('state_name') != names.get(code):
            issues[key].append(f'{agency} state name mismatch')
            continue
        agencies = totals[key]
        if is_total:
            if agency in agencies:
                issues[key].append(f'duplicate {agency} total')
            agencies.add(agency)
            if level == 'cong':
                for field, column in [('name', 'rep_name'), ('party', 'pol_party')]:
                    if column in row:
                        attribution[key].append((agency, field, row[column]))
        else:
            name = row.get('org_name' if agency == 'NIH' else 'inst_name')
            if not valid_institution_name(name):
                issues[key].append(f'missing {agency} institution name')
                continue
        try:
            valid = all(math.isfinite(float(row[f'{metric}_budg_{agency}_cuts'])) for metric in ('econ', 'jobs'))
        except (TypeError, ValueError):
            valid = False
        if not valid:
            kind = 'loss' if is_total else 'institution loss'
            issues[key].append(f'invalid or missing {agency} {kind}')
            continue
        yield raw


def build(data, snapshot):
    """Validate a private copy before the legacy generator can default a missing total to zero."""
    load(data / BOUNDS)
    names = {r['id']: r['name'] for r in load(data / 'table_fy27_states.json')}
    codes = {name: code for code, name in names.items()}
    issues = defaultdict(list)
    totals = defaultdict(set)
    attribution = defaultdict(list)
    with tempfile.TemporaryDirectory() as directory:
        stage = Path(directory)
        for level, agency, total_path, top_path in sources(snapshot):
            for path in (total_path, top_path):
                with (path.open(encoding='utf-8-sig', newline='') as src,
                      (stage / path.name).open('w', encoding='utf-8', newline='') as dst):
                    reader = csv.DictReader(src)
                    headers = reader.fieldnames
                    if not headers or len(headers) != len(set(headers)):
                        raise ValueError(f'missing or duplicate CSV header in {path.name}')
                    writer = csv.DictWriter(dst, fieldnames=headers)
                    writer.writeheader()
                    writer.writerows(validated_rows(reader, level, agency, path == total_path,
                                                    names, codes, totals, issues, attribution))
        generate_cards(stage, stage, bounds=data / BOUNDS, output=stage / FILES['cong'],
                       state_output=stage / FILES['state'])
        cards = {level: load(stage / filename) for level, filename in FILES.items()}
    for key, agencies in totals.items():
        level = 'cong' if '-' in key else 'state'
        for agency in ('NIH', 'NSF'):
            if agency not in agencies:
                issues[key].append(f'missing {agency} total')
        if key not in cards[level] and key not in issues:
            issues[key].append('not covered by generator')
        if key in issues:
            cards[level].pop(key, None)
    return cards, issues, attribution


def write_cards(data, output):
    for level, filename in FILES.items():
        (data / filename).write_text(json.dumps(output[level], allow_nan=False))


ROSTER_PUNCTUATION = str.maketrans({'“': '"', '”': '"', '‘': "'", '’': "'", '‐': '-', '‑': '-'})


def roster_text(value):
    # Preserve letters, accents and initials. Only normalize typography and suffix commas.
    value = ' '.join(value.split()).translate(ROSTER_PUNCTUATION)
    return re.sub(r', (?=(?:Jr|Sr)\.?$)', ' ', value)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError(f'duplicate {key} in {path.name}')
            result[key] = value
        return result
    return json.loads(path.read_text(), object_pairs_hook=unique)


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def same_json(left, right):
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(same_json(left[k], right[k]) for k in left)
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(same_json(a, b) for a, b in zip(left, right))
    return isinstance(left, bool) == isinstance(right, bool) and left == right


def stale_cards(data, built, results):
    stale = []
    for level, filename in FILES.items():
        original = load(data / filename)
        for key, card in built[level].items():
            if not same_json(original.get(key), card):
                stale.append(key)
        stale.extend(key for key in original.keys() - built[level].keys() if key not in results)
    return sorted(stale)


def roster_conflicts(result, values):
    conflicts = []
    for source, field, value in values:
        expected = result['expected_rep'][field]
        if value != expected:
            cosmetic = (isinstance(value, str) and isinstance(expected, str)
                        and roster_text(value) == roster_text(expected))
            messages = result['warnings'] if cosmetic else conflicts
            message = f'{source} rep {field}: {value} vs expected: {expected}'
            if message not in messages:
                messages.append(message)
    return conflicts


def inventory(data, source_errors, built=None, attribution=None):
    roster = load(data / 'legislators.json')
    states = load(data / 'table_fy27_states.json')
    districts = load(data / 'table_fy27_districts.json')
    names = {r['id']: r['name'] for r in states}
    cards = {}
    results = {}
    if set(names) != set(FIPS_TO_STATE.values()):
        source_errors = dict(source_errors)
        for code in set(FIPS_TO_STATE.values()) - names.keys():
            source_errors[code] = [*source_errors.get(code, []), 'missing map state']
    for level, rows in [('state', states), ('cong', districts)]:
        entries = load(data / FILES[level]) if built is None else built[level]
        for key in entries:
            if key in cards or ('-' in key) != (level == 'cong'):
                raise ValueError(f'duplicate or misplaced card {key}')
        cards.update(entries)
        for row in rows:
            key = district_key(row['id']) if level == 'cong' else row['id']
            if key in results:
                results[key]['issues'].append('duplicate map key')
                continue
            code = key[:2]
            issues = list(source_errors.get(key, []))
            result = results[key] = {'issues': issues, 'warnings': [], 'map_id': row['id'], 'status': 'not rendered'}
            if code not in FIPS_TO_STATE.values():
                issues.append('unknown state code')
            people = []
            if level == 'cong':
                if key != row['name']:
                    issues.append(f'map name mismatch: {row["name"]}')
                result['rep_key'] = key.replace('-98', '-00')
                rep = roster['reps'].get(result['rep_key'])
                if rep:
                    people.append(rep)
                elif row.get('rep_name') != 'Vacant':
                    issues.append('missing representative')
                result['expected_rep'] = rep or {'name': 'Vacant', 'party': row.get('rep_party')}
                values = [('map', field, row.get(f'rep_{field}')) for field in ('name', 'party')]
                if attribution:
                    values.extend(attribution.get(key, []))
                issues.extend(roster_conflicts(result, values))
            senators = roster['sens'].get(code)
            if senators:
                people.extend([senators['junior'], senators['senior']])
            elif code not in ('DC', 'AS', 'GU', 'MP', 'PR', 'VI'):
                issues.append('missing senators')
            result['people'] = people
            card = entries.get(key)
            if card is None:
                issues.append('missing card')
                result['status'] = 'missing'
                continue
            if card.get('state_code') != code or card.get('state') != names.get(code):
                issues.append('state mismatch')
            if level == 'cong' and (card.get('GEOID') != int(row['id']) or card.get('CD119FP') != key[-2:]):
                issues.append('district mismatch')
            for institute in ('NIA', 'NCI', 'NIAID'):
                field = f'budg_{institute}_cuts_econ_loss'
                if not number(card.get(field)) or card[field] != 0:
                    issues.append(f'{field}: expected zero')
            for field in ('state_bounds', 'district_bounds') if level == 'cong' else ('state_bounds',):
                bounds = card.get(field)
                for axis in ('lat', 'lng'):
                    low = bounds.get(f'min_{axis}') if isinstance(bounds, dict) else None
                    high = bounds.get(f'max_{axis}') if isinstance(bounds, dict) else None
                    if not number(low) or not number(high) or low >= high:
                        issues.append(f'invalid {field} {axis}')
            for agency in ('NIH', 'NSF', 'total'):
                for metric, column, tolerance in [('econ', 'econ_loss', .01), ('job', 'jobs_lost', .0001)]:
                    field = f'budg_{agency}_cuts_{metric}_loss'
                    actual = card.get(field)
                    expected = row.get(f'{agency.lower()}_{column}')
                    if not number(actual) or not number(expected) or abs(actual - expected) > tolerance:
                        issues.append(f'{field}: card {actual} vs map {expected}')
                if agency != 'total':
                    items = card.get(f'top_{agency.lower()}_impact')
                    if not isinstance(items, list) or not 1 <= len(items) <= 3 or any(
                        not isinstance(item, dict) or not valid_institution_name(item.get('org_name')) or not all(
                            number(item.get(f'budg_{agency}_cuts_{metric}_loss')) for metric in ('econ', 'job'))
                        for item in items
                    ):
                        issues.append(f'missing or invalid {agency} institutions')
                        continue
                    if len({item['org_name'] for item in items}) != len(items):
                        issues.append(f'duplicate {agency} institution')
                    losses = [item[f'budg_{agency}_cuts_econ_loss'] for item in items]
                    if any(first < second for first, second in zip(losses, losses[1:])):
                        issues.append(f'out-of-order {agency} institutions')
            result['card_sha256'] = hashlib.sha256(json.dumps(card, sort_keys=True).encode()).hexdigest()
    for key in (cards.keys() | source_errors.keys()) - results.keys():
        results[key] = {'issues': ['unexpected key', *source_errors.get(key, [])], 'status': 'unexpected'}
    for key, result in results.items():
        if result['issues']:
            cards.pop(key, None)
            if result['status'] == 'not rendered':
                result['status'] = 'mismatch'
    return cards, results, {'states': len(states), 'districts': len(districts)}


def labels(work, selected):
    # Use the website formatters, but derive expected values from the input, not the DOM.
    js = '''
    import { formatCurrency as usd, formatNumber } from './src/lib/constants.ts'
    import { readFileSync } from 'node:fs'
    const labels = {}
    for (const [key, card] of Object.entries(JSON.parse(readFileSync(0, 'utf8')))) {
      const id = card.CD119FP
      const title = !id ? card.state : card.state + ' ' + (id === '00' ? 'At Large' :
        key === 'DC-98' ? 'No District' : 'District ' + Number(id))
      const lines = labels[key] = ['White House FY27 Budget Proposal', title + ' — FY2027 Science Funding Impact',
        'Job Loss: ' + formatNumber(card.budg_total_cuts_job_loss),
        'Total Economic Loss: ' + usd(card.budg_total_cuts_econ_loss)]
      for (const agency of ['NIH', 'NSF']) {
        const field = `budg_${agency}_cuts_econ_loss`
        lines.push(agency + ': ' + usd(card[field]))
        for (const inst of card[`top_${agency.toLowerCase()}_impact`]) lines.push(inst.org_name + ' ' + usd(inst[field]))
      }
    }
    console.log(JSON.stringify(labels))'''
    return json.loads(subprocess.check_output(
        ['node', '--experimental-strip-types', '--input-type=module', '-e', js],
        cwd=work, input=json.dumps(selected).encode()))


class PreviewHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/scorecard?'):
            self.path = '/index.html'
        super().do_GET()

    def log_message(self, *args):
        pass


PNG_DIR = 'report-cards-fy27-v2'


def reject_conflicts(folder, results, conflicts):
    for key, result in results.items():
        conflict = conflicts.get(key) or conflicts.get(key[:2])
        if not conflict or result['status'] in ('missing', 'unexpected', 'mismatch'):
            continue
        result['status'] = 'mismatch'
        result['issues'].append(conflict)
        result.pop('png', None)
        result.pop('png_sha256', None)
        (folder / f'report-card-{key}.png').unlink(missing_ok=True)


def tile_conflicts(key, result, values):
    conflicts = roster_conflicts(result, (('tile', field, value) for field, value in values))
    return {key: '; '.join(conflicts)} if conflicts else {}


async def capture(site, results, expected):
    from report_card_generator import BrowserPool, TileConflict, async_playwright, render_preview, BASE_URL, DEV_PORT
    folder = site / PNG_DIR
    folder.mkdir()
    with ThreadingHTTPServer(('localhost', DEV_PORT), partial(PreviewHandler, directory=site)) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            async with async_playwright() as playwright:
                pool = BrowserPool(1)
                await pool.initialize(playwright)
                page = await pool.acquire()
                try:
                    for key, lines in expected.items():
                        result = results[key]
                        if result['status'] == 'mismatch':
                            continue
                        for person in result['people']:
                            name = person['name'].replace('""', '"')
                            party = {'Republican': 'R', 'Democrat': 'D'}.get(person['party'], 'I')
                            lines.append(f'{name} ({party})' if name else 'Vacant Seat')
                        route = f'/scorecard?stateCode={key[:2]}&fiscalYear=fy27'
                        if '-' in key:
                            route += f'&districtId={key[-2:]}'
                        result['route'] = route
                        path = folder / f'report-card-{key}.png'
                        try:
                            image, result['tile_404s'] = await render_preview(
                                page, BASE_URL + route + '&chromeless=true', lines, 2 if '-' in key else 1,
                                partial(tile_conflicts, key, result))
                            path.write_bytes(image)
                            await page.reload(wait_until='domcontentloaded')
                            # Reload mounts both maps and probes the new PNG before showing the button.
                            button = page.get_by_title('Download report card image')
                            await button.wait_for()
                            async with page.expect_download() as event:
                                await button.click()
                            download = await event.value
                            checksum = digest(path)
                            if digest(await download.path()) != checksum:
                                raise ValueError('downloaded PNG differs from fresh capture')
                            await download.delete()
                            result.update(status='rendered', png=str(path.relative_to(site.parent)), png_sha256=checksum)
                        except TileConflict as exc:
                            reject_conflicts(folder, results, exc.conflicts)
                        except Exception as exc:
                            path.unlink(missing_ok=True)
                            result['issues'].append(str(exc))
                            result['status'] = 'failed'
                        print(key, result['status'], result['issues'], flush=True)
                finally:
                    await pool.close()
        finally:
            server.shutdown()


def build_site(work, site, cards):
    write_cards(work / 'src/data', {level: {k: v for k, v in cards.items() if ('-' in k) == (level == 'cong')}
                                    for level in FILES})
    subprocess.run([work / 'node_modules/.bin/vite', 'build', '--mode', 'card-preview', '--outDir', site,
                    '--logLevel', 'error'], cwd=work, check=True)


def run(args, work, report):
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    report['revision'] = revision
    if subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT):
        raise ValueError('Commit changes before previewing a fixed revision')
    archive = work / 'snapshot.tar'
    subprocess.run(['git', 'archive', '-o', archive, revision, 'src', 'public', 'content', 'index.html',
                    'package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig*.json'], cwd=ROOT, check=True)
    shutil.unpack_archive(archive, work)
    archive.unlink()
    (work / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
    data = work / 'src/data'
    inputs = [data / name for name in (*FILES.values(), 'table_fy27_states.json', 'table_fy27_districts.json', 'legislators.json')]
    for path in inputs:
        load(path)
    source_errors = {}
    built = attribution = None
    if args.source:
        snapshot = work / 'inputs'
        snapshot.mkdir()
        inputs.append(data / BOUNDS)
        for _, _, totals, top in sources(args.source):
            for path in (totals, top):
                inputs.append(Path(shutil.copyfile(path, snapshot / path.name)))
    report['inputs'] = {p.name: digest(p) for p in inputs}
    if args.source:
        built, source_errors, attribution = build(data, snapshot)
    cards, results, counts = inventory(data, source_errors, built, attribution)
    report['stale'] = stale_cards(data, built, results) if args.source else None
    report.update(cards=results, map_counts=counts,
                  missing=[k for k, v in results.items() if v['status'] == 'missing'])
    if counts != {'states': 56, 'districts': 441} or len(results) != 497:
        report['errors'].append('unexpected FY27 map coverage')
    if args.keys:
        for key in args.keys:
            if key not in results or args.keys.count(key) > 1:
                report['errors'].append(f'unknown or repeated selection: {key}')
    staged = work / 'site'
    build_site(work, staged, cards)
    selected = {k: card for k, card in cards.items() if not args.keys or k in args.keys}
    if selected:
        asyncio.run(capture(staged, results, labels(work, selected)))
    finalize(work, args.output, cards, report)
    report['complete'] = not args.keys and not report['errors'] and all(
        v['status'] == 'rendered' and not v['issues'] for v in results.values())


def finalize(work, output, cards, report):
    results = report['cards']
    report['mismatches'] = [k for k, v in results.items() if v['status'] == 'mismatch']
    rejected = cards.keys() & set(report['mismatches'])
    staged = work / 'site'
    site = output / 'site'
    if rejected:
        for key in rejected:
            del cards[key]
        build_site(work, site, cards)
        shutil.move(staged / PNG_DIR, site / PNG_DIR)
    else:
        shutil.move(staged, site)
    report['card_count'] = len(cards)
    online = output / 'data'
    online.mkdir()
    for name in FILES.values():
        shutil.copyfile(work / 'src/data' / name, online / name)
    report['online_sha256'] = {name: digest(online / name) for name in FILES.values()}
    report['rendered'] = sum(v['status'] == 'rendered' for v in results.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--current', action='store_true')
    mode.add_argument('--source', type=Path, help='flat directory containing eight FY27 CSVs')
    parser.add_argument('--output', type=Path, required=True, help='new folder outside the checkout')
    parser.add_argument('--keys', nargs='+', help='partial render, e.g. AL AL-01 DC-98 AK-00')
    args = parser.parse_args()
    args.output = args.output.resolve()
    if args.output.is_relative_to(ROOT) or args.output.exists():
        parser.error('output must be a new directory outside the checkout')
    args.output.mkdir(parents=True)
    report = {'mode': 'current-data preview (no CSV verification)' if args.current else 'CSV preview',
              'selection': args.keys, 'complete': False, 'errors': []}
    try:
        with tempfile.TemporaryDirectory() as directory:
            run(args, Path(directory), report)
    except Exception as exc:
        report['errors'].append(str(exc))
    finally:
        manifest = args.output / 'manifest.json'
        manifest.write_text(json.dumps(report, indent=2))
        print(report['mode'], manifest, 'complete:', report['complete'], report['errors'])
    return 0 if report['complete'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
