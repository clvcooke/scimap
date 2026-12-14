from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import select_termination_release as selector


PUBLIC = 'https://data.scienceimpacts.org/terminations'
LATEST = 'terminations/latest-validated.json'
WEBSITE = 'terminations/website-release.json'


class SelectionTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.record = self.root / 'selection.json'
        self.events = []
        self.objects = {}
        self.manifests = {}
        self.listing = None
        self.archive_occupied = False
        self.fail_pointer_write = False
        self.stale_authenticated = False
        self.stale_public = False
        self.output = io.StringIO()
        self.enterContext(redirect_stdout(self.output))
        self.enterContext(redirect_stderr(self.output))
        self.enterContext(patch.dict(os.environ, {
            'R2_ACCESS_KEY_ID': 'test-access', 'R2_SECRET_ACCESS_KEY': 'test-secret',
            'R2_ENDPOINT': 'https://test.r2.cloudflarestorage.com',
            'AWS_REGION': 'us-east-1', 'AWS_DEFAULT_OUTPUT': 'text', 'AWS_PAGER': 'less',
            'AWS_CLI_AUTO_PROMPT': 'on', 'AWS_MAX_ATTEMPTS': '9', 'AWS_SESSION_TOKEN': 'stale-token',
        }, clear=True))
        self.enterContext(patch('subprocess.run', side_effect=self.run_aws))
        self.enterContext(patch.object(selector, 'fetch', side_effect=self.fetch))
        self.upload, self.candidate = self.release('candidate', '2026-10-26')
        _, self.prior = self.release('prior', '2026-10-23')

    def release(self, release_id, cutoff):
        url = f'{PUBLIC}/releases/{release_id}/manifest.json'
        artifacts = {
            name: {'path': name + '.json', 'sha256': hashlib.sha256(name.encode()).hexdigest()}
            for name in ('states', 'history', 'institutions', 'state_totals')
        }
        manifest = {
            'schema_version': 1, 'release_id': release_id, 'as_of': cutoff, 'reporting_week': '2026-10-23',
            'validation': {'status': 'passed'}, 'release_validation': {'status': 'passed'}, 'approval_candidate': True,
            'code': {'scimap': {'dirty': False}, 'SciMap_Maps': {'dirty': False}},
            'institution_points': {'minimum_current_loss_dollars': 0.005, 'requires_positive_current_grant_count': True},
            'artifacts': {'tables': {'states': artifacts['states']}, 'downloads': {'history': artifacts['history']},
                          'institutions': artifacts['institutions'], 'state_totals': artifacts['state_totals']},
        }
        self.manifests[url] = json.dumps(manifest).encode()
        digest = hashlib.sha256(self.manifests[url]).hexdigest()
        receipt = self.root / f'{release_id}.json'
        receipt.write_text(json.dumps({
            'status': 'published', 'release_id': release_id, 'public_url': url.rsplit('/', 1)[0],
            'manifest_sha256': digest, 'public_samples': [{**item, 'matches': True} for item in artifacts.values()],
        }))
        return receipt, {'schema_version': 1, 'release_id': release_id, 'as_of': cutoff,
                         'reporting_week': '2026-10-23', 'manifest_url': url, 'manifest_sha256': digest}

    def args(self, *flags, pointer='latest-validated'):
        return selector.parse_args(['--upload-record', str(self.upload), '--pointer', pointer, *flags])

    def apply(self, *, pointer='latest-validated', approval=()):
        return selector.select(self.args('--apply', '--record', str(self.record), *approval, pointer=pointer))

    def audit(self):
        return json.loads(self.record.read_text())

    def operations(self):
        return [name for name, _ in self.events]

    def fetch(self, url):
        if url in self.manifests:
            return self.manifests[url]
        self.assertTrue(url.startswith(PUBLIC + '/'))
        key, query = url.removeprefix(PUBLIC + '/').split('?', 1)
        self.assertRegex(query, r'^verify=[0-9a-f]{32}$')
        self.events.append(('public', key))
        return json.dumps(self.prior).encode() if self.stale_public else self.objects['terminations/' + key]

    def run_aws(self, command, *, capture_output, text, env):
        # AWS CLI/S3 contract: credentials are environment-only, service settings are pinned.
        self.assertEqual(command[:2], ['aws', 's3api'])
        self.assertTrue(capture_output and text)
        def option(flag):
            return command[command.index(flag) + 1]
        self.assertEqual(option('--endpoint-url'), 'https://test.r2.cloudflarestorage.com')
        self.assertEqual(option('--bucket'), 'scimap-data')
        self.assertEqual(option('--region'), 'auto')
        self.assertEqual(option('--output'), 'json')
        self.assertIn('--no-cli-pager', command)
        self.assertIn('--no-cli-auto-prompt', command)
        self.assertEqual(env['AWS_DEFAULT_OUTPUT'], 'json')
        self.assertEqual(env['AWS_PAGER'], '')
        self.assertEqual(env['AWS_CLI_AUTO_PROMPT'], 'off')
        self.assertEqual(env['AWS_REGION'], 'auto')
        self.assertEqual(env['AWS_ACCESS_KEY_ID'], 'test-access')
        self.assertEqual(env['AWS_SECRET_ACCESS_KEY'], 'test-secret')
        self.assertNotIn('AWS_SESSION_TOKEN', env)
        for value in ('test-access', 'test-secret'):
            self.assertNotIn(value, ' '.join(command))
        operation = command[2]
        stdout = '{}'
        returncode = 0
        if operation == 'list-objects-v2':
            self.assertIn('--no-paginate', command)
            prefix = option('--prefix')
            self.assertIn(prefix, (LATEST, WEBSITE))
            self.events.append(('list', prefix))
            contents = [{'Key': key} for key in self.objects if key.startswith(prefix)]
            stdout = self.listing if self.listing is not None else json.dumps({
                'KeyCount': len(contents), 'IsTruncated': False, 'Contents': contents,
            })
        else:
            key = option('--key')
            if operation == 'get-object':
                self.events.append(('get', key))
                body = self.objects[key]
                if self.stale_authenticated and 'put' in self.operations():
                    body = json.dumps(self.prior).encode()
                # get-object returns metadata on stdout, but writes the body to its positional file argument.
                Path(command[7]).write_bytes(body)
            elif operation == 'put-object':
                self.assertEqual(env['AWS_MAX_ATTEMPTS'], '1')
                self.assertEqual(option('--content-type'), 'application/json')
                if key.startswith('terminations/selections/'):
                    self.events.append(('archive', key))
                    self.assertEqual(option('--if-none-match'), '*')
                    if self.archive_occupied:
                        return subprocess.CompletedProcess(command, 254, '', 'PreconditionFailed')
                else:
                    self.assertIn(key, (LATEST, WEBSITE))
                    self.events.append(('put', key))
                    self.assertEqual(option('--cache-control'), 'no-cache')
                    self.assertEqual(self.audit()['status'], 'write_started')
                    if self.fail_pointer_write:
                        returncode = 255  # The server stored the body, but the response was lost.
                self.objects[key] = Path(option('--body')).read_bytes()
            else:
                self.fail(f'Unexpected operation: {operation}')
        return subprocess.CompletedProcess(command, returncode, stdout, 'diagnostic containing test-secret' if returncode else '')

    def test_dry_run_does_not_write_or_mistake_similarly_named_object_for_pointer(self):
        self.objects[LATEST + '.backup'] = b'ignored'
        result = selector.select(self.args('--record', str(self.record)))
        self.assertEqual(result['status'], 'prepared')
        self.assertIsNone(result['previous'])
        self.assertEqual(self.events, [('list', LATEST)])
        self.assertFalse(self.record.exists())

    def test_success_archives_previous_then_writes_once_and_verifies(self):
        self.objects[LATEST] = json.dumps(self.prior).encode()
        result = self.apply()
        self.assertEqual(result, self.audit())
        self.assertEqual(result['status'], 'selected')
        self.assertEqual(self.operations(), ['list', 'get', 'archive', 'put', 'get', 'public'])
        history = json.loads(self.objects[self.events[2][1]])
        self.assertEqual(history['previous'], self.prior)
        self.assertEqual(history['selection'], result['selection'])
        new = json.loads(self.objects[LATEST])
        new.pop('selected_at')
        self.assertEqual(new, self.candidate)
        self.assertNotIn(WEBSITE, self.objects)

    def test_older_website_release_can_be_selected_with_recorded_approval(self):
        self.objects[WEBSITE] = json.dumps(self.candidate).encode()
        self.upload = self.root / 'prior.json'
        result = self.apply(pointer='website-release', approval=('--approved-by', 'Review team', '--reason', 'Rollback'))
        self.assertEqual(result['previous'], self.candidate)
        self.assertEqual(result['selection']['release_id'], 'prior')
        self.assertEqual(result['selection']['approved_by'], 'Review team')
        self.assertEqual(result['selection']['reason'], 'Rollback')
        self.assertNotIn(LATEST, self.objects)

    def test_website_authorization_and_historical_latest_are_checked_before_aws(self):
        with self.assertRaisesRegex(ValueError, 'authorization'):
            selector.select(self.args('--approved-by', 'Review team', '--reason', ' ', pointer='website-release'))
        with self.assertRaisesRegex(ValueError, 'Historical'):
            selector.select(self.args('--historical'))
        self.assertEqual(self.events, [])

    def test_older_latest_release_is_refused(self):
        self.objects[LATEST] = json.dumps(self.candidate).encode()
        self.upload = self.root / 'prior.json'
        with self.assertRaisesRegex(ValueError, 'backwards'):
            self.apply()
        self.assertEqual(self.operations(), ['list', 'get'])
        self.assertFalse(self.record.exists())

    def test_unpublished_corrupt_or_unsupported_releases_cannot_be_selected(self):
        receipt = json.loads(self.upload.read_text())
        self.upload.write_text(json.dumps({**receipt, 'status': 'uploading'}))
        with self.assertRaisesRegex(ValueError, 'completed'):
            self.apply()
        url = self.candidate['manifest_url']
        self.manifests[url] = b'{"schema_version":2}'
        self.upload.write_text(json.dumps(receipt))
        with self.assertRaisesRegex(ValueError, 'checksum'):
            self.apply()
        receipt['manifest_sha256'] = hashlib.sha256(self.manifests[url]).hexdigest()
        self.upload.write_text(json.dumps(receipt))
        with self.assertRaisesRegex(ValueError, 'Unsupported'):
            self.apply()
        self.assertEqual(self.events, [])

    def test_malformed_or_incomplete_listing_is_not_treated_as_absence(self):
        for listing in ('', 'text output', '{}', '{"KeyCount":1,"IsTruncated":false}',
                        '{"KeyCount":0,"IsTruncated":true,"NextContinuationToken":"next"}'):
            with self.subTest(listing=listing):
                self.events.clear()
                self.listing = listing
                with self.assertRaises(RuntimeError):
                    self.apply()
                self.assertEqual(self.operations(), ['list'])
                self.assertFalse(self.record.exists())

    def test_malformed_existing_pointer_is_not_replaced(self):
        for body in (b'not JSON', b'[]', b'{}', json.dumps({**self.prior, 'as_of': '20261023'}).encode()):
            with self.subTest(body=body):
                self.events.clear()
                self.objects[LATEST] = body
                with self.assertRaises(ValueError):
                    self.apply()
                self.assertEqual(self.operations(), ['list', 'get'])
                self.assertEqual(self.objects[LATEST], body)

    def test_occupied_archive_prevents_pointer_write(self):
        self.archive_occupied = True
        self.objects[LATEST] = json.dumps(self.prior).encode()
        with self.assertRaisesRegex(RuntimeError, 'put-object'):
            self.apply()
        self.assertEqual(self.operations(), ['list', 'get', 'archive'])
        self.assertEqual(self.audit()['status'], 'failed_before_write')

    def test_both_readbacks_must_match_to_confirm(self):
        for boundary, message in (('authenticated', 'Object-store pointer differs'), ('public', 'Public pointer verification failed')):
            with self.subTest(boundary=boundary):
                self.objects[LATEST] = json.dumps(self.prior).encode()
                self.events.clear()
                self.record.unlink(missing_ok=True)
                self.stale_authenticated = boundary == 'authenticated'
                self.stale_public = boundary == 'public'
                with self.assertRaisesRegex(RuntimeError, message):
                    self.apply()
                expected = ['list', 'get', 'archive', 'put', 'get']
                self.assertEqual(self.operations(), expected if self.stale_authenticated else expected + ['public'])
                self.assertEqual(self.audit()['status'], 'unconfirmed')

    def test_uncertain_put_is_not_retried_and_receipt_cannot_be_reused(self):
        self.fail_pointer_write = True
        with self.assertRaisesRegex(RuntimeError, 'put-object') as error:
            self.apply()
        self.assertEqual(self.operations(), ['list', 'archive', 'put'])
        self.assertEqual(json.loads(self.objects[LATEST]), self.audit()['selection'])
        self.assertEqual(self.audit()['status'], 'unconfirmed')
        self.assertNotIn('test-secret', self.output.getvalue() + str(error.exception))
        with self.assertRaises(FileExistsError):
            self.apply()
        self.assertEqual(self.operations(), ['list', 'archive', 'put', 'list', 'get'])
        self.assertEqual(self.audit()['status'], 'unconfirmed')


if __name__ == '__main__':
    unittest.main()
