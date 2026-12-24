import csv
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from generate_report_card_fy27 import FILES, ROOT, build, refresh, sources, write_cards
from preview_fy27 import PNG_DIR, finalize, inventory, load, reject_conflicts, stale_cards

DATA = ROOT / 'src/data'


def sample_inputs(folder, institution='Test University'):
    """Synthetic state/district snapshot with real DC totals and repeated institutions."""
    for level, agency, totals, top in sources(folder, folder):
        key = 'DC' if level == 'state' else 'DC-98'
        card = load(DATA / FILES[level])[key]
        row = {'state': 'DC', 'state_name': card['state'], 'GEOID': '1198',
               f'econ_budg_{agency}_cuts': card[f'budg_{agency}_cuts_econ_loss'],
               f'jobs_budg_{agency}_cuts': card[f'budg_{agency}_cuts_job_loss']}
        name = 'org_name' if agency == 'NIH' else 'inst_name'
        item = {**row, name: institution, f'econ_budg_{agency}_cuts': 1000, f'jobs_budg_{agency}_cuts': 0}
        if level == 'state' and agency == 'NIH':
            del item['state']
        for path, rows in [(totals, [row]), (top, [item, item])]:
            with path.open('w', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=rows[0])
                writer.writeheader()
                writer.writerows(rows)


class PreviewTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.folder = Path(temporary.name)
        sample_inputs(self.folder)

    def build(self):
        return build(DATA, sources(self.folder, self.folder))

    def test_snapshot_updates_and_job_zero_is_not_missing(self):
        cards, errors = self.build()
        self.assertFalse(errors)
        item = cards['cong']['DC-98']['top_nih_impact'][0]
        self.assertEqual(item['budg_NIH_cuts_econ_loss'], 2000)
        self.assertEqual(item['budg_NIH_cuts_job_loss'], 0)
        sample_inputs(self.folder, 'Updated')
        self.assertEqual(self.build()[0]['state']['DC']['top_nsf_impact'][0]['org_name'], 'Updated')

    def test_refresh_uses_map_titles_for_blank_or_absent_total_names(self):
        original, _ = self.build()
        write_cards(self.folder, original)
        table = self.folder / 'table_fy27_states.json'
        table.write_bytes((DATA / table.name).read_bytes())
        for level, _, totals, _ in sources(self.folder, self.folder):
            with totals.open() as stream:
                row = next(csv.DictReader(stream))
            if level == 'state':
                row['state_name'] = ''
            else:
                del row['state_name']
            with totals.open('w', newline='') as stream:
                writer = csv.DictWriter(stream, fieldnames=row)
                writer.writeheader()
                writer.writerow(row)
        refresh(self.folder, sources(self.folder, self.folder))
        for level, key in [('state', 'DC'), ('cong', 'DC-98')]:
            self.assertEqual(load(self.folder / FILES[level])[key]['state'], 'District of Columbia')

    def test_refresh_skips_uncovered_territories_but_preserves_existing_cards(self):
        original, _ = self.build()
        write_cards(self.folder, original)
        table = 'table_fy27_states.json'
        (self.folder / table).write_bytes((DATA / table).read_bytes())
        sample_inputs(self.folder, 'Updated')
        path = self.folder / 'NSF_budget27_cong.csv'
        with path.open('a') as stream:
            stream.write('NA,,6998,263130.34,0.5\n')
        _, gaps = self.build()
        self.assertIn('missing FY27 bounds', gaps['MP-98'])
        refresh(self.folder, sources(self.folder, self.folder))
        for level, key in [('state', 'DC'), ('cong', 'DC-98')]:
            saved = load(self.folder / FILES[level])
            self.assertEqual(set(saved), {key})
            self.assertEqual(saved[key]['top_nsf_impact'][0]['org_name'], 'Updated')
            sample_inputs(self.folder, 'Rejected')
            totals = self.folder / f'NIH_budget27_{level}.csv'
            totals.write_text(totals.read_text().splitlines()[0] + '\n')
            with self.assertRaisesRegex(SystemExit, 'would remove existing card'):
                refresh(self.folder, sources(self.folder, self.folder))
            self.assertEqual(load(self.folder / FILES[level]), saved)

    def test_mp_alias_normalizes_totals_and_institutions_before_validation(self):
        for _, _, totals, top in sources(self.folder, self.folder):
            for path in (totals, top):
                with path.open() as stream:
                    rows = list(csv.DictReader(stream))
                for row in rows:
                    row.update(state='NA', state_name='Northern Mariana', GEOID='6998')
                with path.open('w', newline='') as stream:
                    writer = csv.DictWriter(stream, fieldnames=rows[0])
                    writer.writeheader()
                    writer.writerows(rows)
        cards, gaps = self.build()
        self.assertEqual(gaps, {'MP': ['missing FY27 bounds'], 'MP-98': ['missing FY27 bounds']})
        self.assertEqual(cards, {'state': {}, 'cong': {}})
        table = 'table_fy27_states.json'
        (self.folder / table).write_bytes((DATA / table).read_bytes())
        bounds = {'state_bounds': {}, 'district_bounds': {}}
        write_cards(self.folder, {'state': {'MP': bounds}, 'cong': {'MP-98': bounds}})
        cards, errors = build(self.folder, sources(self.folder, self.folder))
        self.assertFalse(errors)
        for card in (cards['state']['MP'], cards['cong']['MP-98']):
            self.assertEqual(card['state'], 'Northern Mariana Islands')
            self.assertEqual(card['state_code'], 'MP')

    def test_stale_rankings_are_separate_from_rebuild_errors(self):
        original, _ = self.build()
        original['state']['DC']['budg_NIA_cuts_econ_loss'] = 0
        write_cards(self.folder, original)
        self.assertEqual(stale_cards(self.folder, self.build()[0]), [])
        sample_inputs(self.folder, 'Updated')
        rebuilt, errors = self.build()
        self.assertFalse(errors)
        self.assertEqual(stale_cards(self.folder, rebuilt), ['DC', 'DC-98'])

    def test_institutions_must_match_their_geography(self):
        for level, agency, _, path in sources(self.folder, self.folder):
            key = 'DC' if level == 'state' else 'DC-98'
            with self.subTest(level=level, agency=agency):
                sample_inputs(self.folder)
                with path.open() as stream:
                    rows = list(csv.DictReader(stream))
                rows[0]['state'] = 'MD' if level == 'cong' else 'DC'
                rows[0]['state_name'] = 'Maryland'
                with path.open('w', newline='') as stream:
                    writer = csv.DictWriter(stream, fieldnames=rows[0])
                    writer.writeheader()
                    writer.writerows(rows)
                cards, issues = self.build()
                self.assertNotIn(key, cards[level])
                field = 'code' if level == 'cong' else 'name'
                self.assertIn(f'{agency} state {field} mismatch', issues[key])

    def test_state_totals_and_institutions_check_optional_district_prefix(self):
        for level, agency, totals, top in sources(self.folder, self.folder):
            if level != 'state':
                continue
            for path in (totals, top):
                with self.subTest(path=path.name):
                    original = path.read_text()
                    path.write_text(original.replace('1198', '2408'))
                    cards, issues = self.build()
                    self.assertNotIn('DC', cards['state'])
                    self.assertIn(f'{agency} GEOID state mismatch', issues['DC'])
                    path.write_text(original.replace(',GEOID,', ',').replace(',1198,', ','))
                    self.assertFalse(self.build()[1])

    def test_confirmed_conflicts_filter_final_online_inputs_and_prior_pngs(self):
        work = self.folder / 'work'
        data = work / 'src/data'
        data.mkdir(parents=True)
        folder = work / 'site' / PNG_DIR
        folder.mkdir(parents=True)
        cards = {key: {'state_code': key[:2]} for key in ('DC', 'DC-98', 'AL-01', 'AL', 'AL-02', 'AK')}
        results = {key: {'status': 'not rendered', 'issues': []} for key in cards}
        results['AL']['status'] = 'failed'
        for key in ('DC', 'AL-02'):
            results[key].update(status='rendered', png=key, png_sha256='old')
            (folder / f'report-card-{key}.png').write_bytes(b'captured')
        reject_conflicts(folder, results, {'DC': 'overview no_data', 'AL-01': 'district loss mismatch'})
        report = {'cards': results}
        with patch('preview_fy27.subprocess.run') as vite:
            vite.side_effect = lambda *args, **kwargs: (self.folder / 'site').mkdir()
            finalize(work, self.folder, cards, report)
        self.assertEqual(set(report['mismatches']), {'DC', 'DC-98', 'AL-01'})
        self.assertNotIn('png_sha256', results['DC'])
        self.assertEqual(report['rendered'], 1)
        self.assertEqual(report['card_count'], 3)
        self.assertEqual([p.name for p in (self.folder / 'site' / PNG_DIR).iterdir()], ['report-card-AL-02.png'])
        for level, keys in [('state', {'AL', 'AK'}), ('cong', {'AL-02'})]:
            name = FILES[level]
            online = self.folder / 'data' / name
            self.assertEqual(set(load(data / name)), keys)
            self.assertEqual(set(load(online)), keys)
            self.assertEqual(report['online_sha256'][name], hashlib.sha256(online.read_bytes()).hexdigest())

    def test_current_inventory_only_offers_matching_cards(self):
        eligible, results, _ = inventory(DATA, {})
        self.assertIn('AL', eligible)
        self.assertIn('AL-01', eligible)
        self.assertIn('DC-98', eligible)
        self.assertNotIn('AR-01', eligible)
        self.assertEqual(results['AR-01']['status'], 'mismatch')

    def test_missing_and_duplicate_totals_are_not_silently_used(self):
        path = self.folder / 'NSF_budget27_cong.csv'
        header, row = path.read_text().splitlines()
        for rows, error in [([], 'missing'), ([row, row], 'duplicate')]:
            path.write_text('\n'.join([header, *rows]))
            cards, errors = self.build()
            self.assertNotIn('DC-98', cards['cong'])
            self.assertIn(f'{error} NSF total', errors['DC-98'])

    def test_zero_total_is_a_value_but_blank_is_a_gap(self):
        path = self.folder / 'NSF_budget27_state.csv'
        header, row = path.read_text().splitlines()
        prefix = row.rsplit(',', 1)[0]
        path.write_text(f'{header}\n{prefix},0\n')
        cards, issues = self.build()
        self.assertFalse(issues)
        self.assertEqual(cards['state']['DC']['budg_NSF_cuts_job_loss'], 0)
        path.write_text(f'{header}\n{prefix},\n')
        cards, issues = self.build()
        self.assertNotIn('DC', cards['state'])
        self.assertIn('invalid or missing NSF loss', issues['DC'])

    def test_whole_map_checked_even_for_two_cards(self):
        cards, _ = self.build()
        cards['state']['DC']['budg_NSF_cuts_job_loss'] = None
        cards['cong']['DC-98']['budg_total_cuts_econ_loss'] += 1
        write_cards(self.folder, cards)
        for name in ('table_fy27_states.json', 'table_fy27_districts.json', 'legislators.json'):
            (self.folder / name).write_bytes((DATA / name).read_bytes())
        path = self.folder / 'table_fy27_states.json'
        rows = load(path)
        path.write_text(json.dumps([*rows, rows[0]]))
        eligible, results, _ = inventory(self.folder, {})
        self.assertFalse(eligible)
        self.assertEqual(len(results), 497)
        self.assertIn('duplicate map key', results[rows[0]['id']]['issues'])
        self.assertEqual(results['DC-98']['rep_key'], 'DC-00')
        self.assertIn('budg_total_cuts_econ_loss', results['DC-98']['issues'][0])
        self.assertIn('card None', results['DC']['issues'][0])
        self.assertEqual(results['PR-98']['status'], 'missing')

    def test_duplicate_json_is_not_last_write_wins(self):
        path = self.folder / 'bad.json'
        path.write_text('{"AK": {}, "AK": {}}')
        with self.assertRaisesRegex(ValueError, 'duplicate AK'):
            load(path)
