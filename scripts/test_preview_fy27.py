import asyncio
import csv
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

from generate_report_card_fy27 import ROOT, main as generate_cards
from preview_fy27 import (BOUNDS, FILES, PNG_DIR, build, finalize, inventory, load, reject_conflicts,
                          roster_text, sources, stale_cards, tile_conflicts, write_cards)

DATA = ROOT / 'src/data'


def sample_inputs(folder, institution='Test University'):
    """Synthetic state/district snapshot with real DC totals and repeated institutions."""
    for level, agency, totals, top in sources(folder):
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
        cards, issues, _ = build(DATA, self.folder)
        return cards, issues

    def test_snapshot_updates_and_job_zero_is_not_missing(self):
        cards, errors = self.build()
        self.assertFalse(errors)
        item = cards['cong']['DC-98']['top_nih_impact'][0]
        self.assertEqual(item['budg_NIH_cuts_econ_loss'], 2000)
        self.assertEqual(item['budg_NIH_cuts_job_loss'], 0)
        sample_inputs(self.folder, 'Updated')
        self.assertEqual(self.build()[0]['state']['DC']['top_nsf_impact'][0]['org_name'], 'Updated')

    def test_generator_preserves_schema_bounds_names_and_optional_nsf(self):
        sample_inputs(self.folder, 'University ')
        for _, agency, totals, top in sources(self.folder):
            if agency == 'NSF':
                for path in (totals, top):
                    path.write_text(path.read_text().splitlines()[0] + '\n')
            else:
                totals.write_text(totals.read_text().replace('District of Columbia', 'CSV title'))
                top.write_text(top.read_text().replace('District of Columbia', 'CSV title'))
        bounds = load(DATA / BOUNDS)['DC-98']
        generate_cards(self.folder, self.folder, bounds=DATA / BOUNDS,
                       output=self.folder / FILES['cong'], state_output=self.folder / FILES['state'])
        for level, key in [('state', 'DC'), ('cong', 'DC-98')]:
            card = load(self.folder / FILES[level])[key]
            self.assertEqual(card.keys(), load(DATA / FILES[level])[key].keys())
            self.assertEqual(card['state'], 'CSV title')
            self.assertEqual(card['state_bounds'], bounds['state_bounds'])
            self.assertEqual(card['top_nih_impact'][0]['org_name'], 'University ')
            self.assertEqual(card['top_nsf_impact'], [])
            for agency in ('NIA', 'NCI', 'NIAID', 'NSF'):
                self.assertEqual(card[f'budg_{agency}_cuts_econ_loss'], 0)
        self.assertEqual(load(self.folder / FILES['cong'])['DC-98']['district_bounds'], bounds['district_bounds'])

    def test_nih_state_ranking_rejects_unusable_lookup_even_with_a_valid_row(self):
        path = self.folder / 'top5inst_budg27_state.csv'
        with path.open() as stream:
            rows = list(csv.DictReader(stream))
        rows[0].update(state='DC', state_name='', org_name='Missing from ranking', econ_budg_NIH_cuts='9000')
        rows[1]['state'] = 'DC'
        with path.open('w', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)
        cards, issues = self.build()
        self.assertIn('NIH state name mismatch', issues['DC'])
        self.assertNotIn('DC', cards['state'])
        self.assertIn('DC-98', cards['cong'])

    def test_mp_alias_normalizes_totals_and_institutions_before_validation(self):
        for level, agency, totals, top in sources(self.folder):
            for path in (totals, top):
                with path.open() as stream:
                    rows = list(csv.DictReader(stream))
                for row in rows:
                    unnamed = level == 'cong' and agency == 'NSF'
                    row.update(state='NA', state_name='' if unnamed else 'Northern Mariana', GEOID='6998')
                with path.open('w', newline='') as stream:
                    writer = csv.DictWriter(stream, fieldnames=rows[0])
                    writer.writeheader()
                    writer.writerows(rows)
        cards, gaps = self.build()
        self.assertEqual(gaps, {'MP': ['not covered by generator'], 'MP-98': ['not covered by generator']})
        self.assertEqual(cards, {'state': {}, 'cong': {}})

    def test_stale_rankings_are_separate_from_rebuild_errors(self):
        original, _ = self.build()
        write_cards(self.folder, original)
        _, results, _ = inventory(DATA, {}, original)
        self.assertEqual(stale_cards(self.folder, self.build()[0], results), [])
        del original['state']['DC']['budg_NIA_cuts_econ_loss']
        write_cards(self.folder, original)
        self.assertEqual(stale_cards(self.folder, self.build()[0], results), ['DC'])
        sample_inputs(self.folder, 'Updated')
        rebuilt, errors = self.build()
        self.assertFalse(errors)
        self.assertEqual(stale_cards(self.folder, rebuilt, results), ['DC', 'DC-98'])

    def test_stale_comparison_preserves_json_booleans_at_every_depth(self):
        built, _ = self.build()
        original, _ = self.build()
        original['state']['DC']['budg_NCI_cuts_econ_loss'] = False
        original['cong']['DC-98']['top_nih_impact'][0]['budg_NIH_cuts_job_loss'] = False
        write_cards(self.folder, original)
        self.assertEqual(stale_cards(self.folder, built, {}), ['DC', 'DC-98'])
        for value, expected in [(1.0, []), (True, ['DC-98'])]:
            built['cong']['DC-98']['district_bounds']['min_lat'] = 1
            write_cards(self.folder, built)
            built['cong']['DC-98']['district_bounds']['min_lat'] = value
            self.assertEqual(stale_cards(self.folder, built, {}), expected)

    def test_tile_roster_warns_once_and_rejects_conflicting_fragments(self):
        _, results, _ = inventory(DATA, {})
        result = results['DC-98']
        cosmetic = ['name', 'Eleanor  Holmes Norton']
        self.assertEqual(tile_conflicts('DC-98', result, [cosmetic, cosmetic]), {})
        self.assertEqual(len(result['warnings']), 1)
        for conflict in [['name', 'Vacant'], ['party', 'Republican']]:
            conflicts = tile_conflicts('DC-98', result, [['party', 'Democrat'], conflict])
            self.assertIn('DC-98', conflicts)
        reject_conflicts(self.folder, results, conflicts)
        self.assertEqual(result['status'], 'mismatch')
        self.assertEqual(results['DC']['status'], 'not rendered')

    def test_capture_checks_tile_evidence_even_on_timeout_and_partial_load(self):
        with patch.dict('sys.modules', {'playwright.async_api': Mock(), 'tqdm.asyncio': Mock()}):
            from report_card_generator import TileConflict, render_preview

        _, results, _ = inventory(DATA, {})
        result = results['DC-98']
        card = AsyncMock()
        card.inner_text.return_value = 'DC'
        card.screenshot.return_value = b'x' * 60000
        page = AsyncMock()
        page.on = Mock()
        page.remove_listener = Mock()
        nodes = {selector: AsyncMock() for selector in ('[data-tile-attribution]', '[data-tile-conflict]', '[data-map-error]')}
        nodes['[data-scorecard]'] = card
        page.locator = Mock(side_effect=nodes.__getitem__)
        page.evaluate.return_value = []
        nodes['[data-map-error]'].evaluate_all.return_value = []
        nodes['[data-tile-conflict]'].evaluate_all.side_effect = lambda expression: {}
        attribution = nodes['[data-tile-attribution]'].evaluate_all
        card.evaluate_all.return_value = {}

        def render():
            return asyncio.run(render_preview(page, 'http://localhost', ['DC'], 2,
                                              lambda values: tile_conflicts('DC-98', result, values)))

        page.wait_for_function.side_effect = TimeoutError('missing overview')
        attribution.return_value = [['party', 'Republican']]
        with self.assertRaises(TileConflict) as caught:
            render()
        self.assertIn('DC-98', caught.exception.conflicts)
        attribution.return_value = [['name', 'Eleanor  Holmes Norton']]
        with self.assertRaises(TimeoutError):
            render()
        self.assertTrue(result['warnings'])
        page.wait_for_function.side_effect = None
        url = 'https://example.org/tiles_districts_budget27_v7/7/1/2.pbf'
        for reason in ('connection reset', 'invalid protobuf'):
            card.evaluate_all.return_value = {url: reason}
            with self.assertRaisesRegex(ValueError, reason):
                render()
        card.screenshot.assert_not_awaited()
        response = Mock(status=404, url=url)
        page.on.side_effect = lambda event, callback: callback(response)
        self.assertEqual(render()[1], [url])

    def test_stale_coverage_excludes_failed_map_rebuilds(self):
        built, _ = self.build()
        write_cards(self.folder, {'state': {'ZZ': {}, 'AL': {}}, 'cong': {'ZZ-01': {}, 'AL-01': {}}})
        _, results, _ = inventory(DATA, {'AL': ['invalid total']}, built)
        self.assertEqual(stale_cards(self.folder, built, results), ['DC', 'DC-98', 'ZZ', 'ZZ-01'])
        for key in ('AL', 'AL-01'):
            self.assertEqual(results[key]['status'], 'missing')

    def test_duplicate_headers_rejected_before_row_conversion(self):
        for _, _, totals, top in sources(self.folder):
            for path in (totals, top):
                with self.subTest(file=path.name):
                    original = path.read_text()
                    header, rows = original.split('\n', 1)
                    path.write_text(f'{header},{header.split(",")[-1]}\n{rows}')
                    with self.assertRaisesRegex(ValueError, 'duplicate CSV header'):
                        self.build()
                    path.write_text(original)

    def test_snapshot_attribution_checks_both_agencies_against_dc_delegate(self):
        for agency in ('NIH', 'NSF'):
            path = self.folder / f'{agency}_budget27_cong.csv'
            original = path.read_text()
            header, row = original.splitlines()
            for name, party, cosmetic in [('Eleanor  Holmes Norton', 'Democrat', True),
                                           ('Eleanor Holmes Norton', 'Republican', False),
                                           ('Other', 'Democrat', False), ('', 'Democrat', False)]:
                with self.subTest(agency=agency, name=name, party=party):
                    path.write_text(f'{header},rep_name,pol_party\n{row},{name},{party}\n')
                    cards, errors, attribution = build(DATA, self.folder)
                    eligible, results, _ = inventory(DATA, errors, cards, attribution)
                    self.assertEqual('DC-98' in eligible, cosmetic)
                    self.assertTrue(results['DC-98']['warnings' if cosmetic else 'issues'])
            path.write_text(original)

    def test_blank_map_attribution_blocks_occupied_seats(self):
        cards, _ = self.build()
        for name in ('table_fy27_states.json', 'legislators.json'):
            (self.folder / name).write_bytes((DATA / name).read_bytes())
        path = self.folder / 'table_fy27_districts.json'
        dc = next(row for row in load(DATA / path.name) if row['name'] == 'DC-98')
        for field in ('rep_name', 'rep_party'):
            path.write_text(json.dumps([{**dc, field: ''}]))
            eligible, results, _ = inventory(self.folder, {}, cards)
            self.assertNotIn('DC-98', eligible)
            self.assertEqual(results['DC-98']['status'], 'mismatch')

    def test_required_placeholders_and_map_extents(self):
        cards, _ = self.build()
        state, district = cards['state']['DC'], cards['cong']['DC-98']
        del state['budg_NIA_cuts_econ_loss']
        state['budg_NCI_cuts_econ_loss'] = False
        district['budg_NIAID_cuts_econ_loss'] = 1
        del state['state_bounds']
        district['state_bounds']['min_lat'] = float('inf')
        district['district_bounds']['max_lng'] = district['district_bounds']['min_lng']
        eligible, results, _ = inventory(DATA, {}, cards)
        self.assertFalse(eligible)
        for key, fields in [('DC', ('budg_NIA_', 'budg_NCI_', 'state_bounds')),
                            ('DC-98', ('budg_NIAID_', 'state_bounds lat', 'district_bounds lng'))]:
            for field in fields:
                self.assertIn(field, ' '.join(results[key]['issues']))

    def test_inventory_checks_exact_names_and_descending_economic_rank(self):
        cards, _ = self.build()
        for level, key in [('state', 'DC'), ('cong', 'DC-98')]:
            for agency in ('NIH', 'NSF'):
                field = f'top_{agency.lower()}_impact'
                original = cards[level][key][field]
                for ranking, valid in [([('A', 3)], True), ([('A', 3), ('A ', 3)], True),
                                       ([('A', 3), ('B', 2), ('A', 1)], False),
                                       ([('A', 3), ('B', 1), ('C', 2)], False)]:
                    with self.subTest(key=key, agency=agency, ranking=ranking):
                        loss = f'budg_{agency}_cuts_econ_loss'
                        cards[level][key][field] = [
                            {**original[0], 'org_name': name, loss: amount} for name, amount in ranking
                        ]
                        eligible, results, _ = inventory(DATA, {}, cards)
                        self.assertEqual(key in eligible, valid)
                        self.assertEqual(results[key]['status'], 'not rendered' if valid else 'mismatch')
                        self.assertEqual([(i['org_name'], i[loss]) for i in cards[level][key][field]], ranking)
                cards[level][key][field] = original

    def test_current_institution_names_follow_csv_rules_without_rewriting(self):
        for name in ('table_fy27_states.json', 'table_fy27_districts.json', 'legislators.json'):
            (self.folder / name).write_bytes((DATA / name).read_bytes())
        sample_inputs(self.folder, 'University ')
        cards, errors = self.build()
        self.assertFalse(errors)
        write_cards(self.folder, cards)
        eligible, _, _ = inventory(self.folder, {})
        for level, key in [('state', 'DC'), ('cong', 'DC-98')]:
            for agency in ('NIH', 'NSF'):
                field = f'top_{agency.lower()}_impact'
                self.assertEqual(eligible[key][field][0]['org_name'], 'University ')
                item = cards[level][key][field][0]
                for value in (None, 42, '  ', ' NA ', 'NA'):
                    with self.subTest(key=key, agency=agency, value=value):
                        item['org_name'] = value
                        write_cards(self.folder, cards)
                        valid, results, _ = inventory(self.folder, {})
                        self.assertEqual(set(valid), {'DC', 'DC-98'} - {key})
                        self.assertIn(f'missing or invalid {agency} institutions', results[key]['issues'])
                del item['org_name']
                write_cards(self.folder, cards)
                self.assertNotIn(key, inventory(self.folder, {})[0])
                item['org_name'] = 'University '

    def test_institutions_must_match_their_geography(self):
        for level, agency, _, path in sources(self.folder):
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
        for level, agency, totals, top in sources(self.folder):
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
        for key in ('AR-01', 'GA-02', 'WA-08'):
            self.assertIn(key, eligible)
            self.assertTrue(results[key]['warnings'])
            self.assertFalse(results[key]['issues'])
        for key in ('CA-03', 'CO-06', 'NJ-02'):
            self.assertNotIn(key, eligible)
            self.assertEqual(results[key]['status'], 'mismatch')
        self.assertEqual(results['PR-98']['status'], 'missing')

    def test_roster_typography_preserves_meaningful_differences(self):
        self.assertEqual(roster_text(' A.  O’Neil, Jr. '), "A. O'Neil Jr.")
        self.assertNotEqual(roster_text('A. O’Neil'), roster_text('A. Oneil'))
        self.assertNotEqual(roster_text('Independent'), roster_text('Republican'))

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

    def test_preview_rejects_duplicate_bounds_before_generation(self):
        states = 'table_fy27_states.json'
        (self.folder / states).write_bytes((DATA / states).read_bytes())
        for key, raw in [('DC-98', '{"DC-98": {}, "DC-98": {}}'),
                         ('min_lat', '{"DC-98": {"state_bounds": {"min_lat": 38, "min_lat": 30}}}'),
                         ('max_lng', '{"DC-98": {"district_bounds": {"max_lng": -76, "max_lng": -70}}}')]:
            with self.subTest(key=key):
                (self.folder / BOUNDS).write_text(raw)
                with self.assertRaisesRegex(ValueError, f'duplicate {key}'):
                    build(self.folder, self.folder)

    def test_duplicate_json_is_not_last_write_wins(self):
        path = self.folder / 'bad.json'
        path.write_text('{"AK": {}, "AK": {}}')
        with self.assertRaisesRegex(ValueError, 'duplicate AK'):
            load(path)
