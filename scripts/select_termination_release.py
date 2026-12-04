#!/usr/bin/env python3
"""Prepare or apply a verified selection; default is read-only. Also supports rollback.

Only completed immutable uploads are eligible. Both pointers retain an audit copy
of their previous contents. A failed/uncertain pointer write is never retried here.
"""
import argparse
from datetime import date, datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import signal
import tempfile
from urllib.request import Request, urlopen
import uuid

from publish_termination_release import aws, object_listing, raise_interrupt
from termination_point_policy import POINT_POLICY

PUBLIC_BASE = 'https://data.scienceimpacts.org'


def fetch(url):
    request = Request(url, headers={'Cache-Control': 'no-cache', 'User-Agent': 'scimap-release-selector', 'Accept-Encoding': 'identity'})
    with urlopen(request, timeout=60) as response:
        return response.read()


def manifest_url(release_id):
    if not isinstance(release_id, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', release_id):
        raise ValueError('Invalid release ID')
    return f'{PUBLIC_BASE}/terminations/releases/{release_id}/manifest.json'


def selection_date(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError('Invalid selection date; expected YYYY-MM-DD')
    return value


def read_pointer(bucket, key):
    with tempfile.TemporaryDirectory(prefix='scimap-pointer-') as tmp:
        path = Path(tmp) / 'pointer.json'
        aws('s3api', 'get-object', '--bucket', bucket, '--key', key, path, capture=True)
        pointer = json.loads(path.read_bytes())
    if not isinstance(pointer, dict) or type(pointer.get('schema_version')) is not int or pointer['schema_version'] != 1:
        raise ValueError('Invalid object-store pointer schema')
    digest = pointer.get('manifest_sha256')
    if (not isinstance(digest, str) or not re.fullmatch(r'[a-f0-9]{64}', digest)
            or pointer.get('manifest_url') != manifest_url(pointer.get('release_id'))):
        raise ValueError('Invalid object-store pointer')
    selection_date(pointer.get('as_of'))
    return pointer


def prepare(record):
    if record.get('status') != 'published':
        raise ValueError('Only a completed published upload may be selected')
    release_id = record['release_id']
    url = manifest_url(release_id)
    if record.get('public_url') != url.rsplit('/', 1)[0]:
        raise ValueError('Unexpected public release location')
    body = fetch(url)
    if hashlib.sha256(body).hexdigest() != record['manifest_sha256']:
        raise ValueError('Public manifest checksum mismatch')
    manifest = json.loads(body)
    if manifest.get('schema_version') != 1 or manifest.get('release_id') != release_id or manifest.get('validation', {}).get('status') != 'passed' or manifest.get('release_validation', {}).get('status') != 'passed' or not manifest.get('approval_candidate'):
        raise ValueError('Unsupported or unvalidated release')
    if any(manifest['code'][repo].get('dirty', True) for repo in ('scimap', 'SciMap_Maps')):
        raise ValueError('Release was generated from a dirty checkout')
    policy = manifest.get('institution_points', {})
    if policy.get('minimum_current_loss_dollars') != POINT_POLICY['minimum_current_loss_dollars'] or policy.get('requires_positive_current_grant_count') is not True:
        raise ValueError('Unsupported institution point policy')
    samples = {sample['path']: sample for sample in record.get('public_samples', [])}
    artifacts = manifest['artifacts']
    required = [*artifacts['tables'].values(), *artifacts['downloads'].values(), artifacts['institutions'], artifacts['state_totals']]
    for item in required:
        sample = samples.get(item['path'], {})
        if sample.get('matches') is not True or sample.get('sha256') != item['sha256']:
            raise ValueError('Upload record lacks public artifact verification: ' + item['path'])
    return {'schema_version': 1, 'release_id': release_id, 'manifest_url': url,
            'manifest_sha256': record['manifest_sha256'], 'as_of': selection_date(manifest['as_of']),
            'reporting_week': manifest['reporting_week']}


def select(args):
    record = json.loads(Path(args.upload_record).read_text())
    selection = prepare(record)
    key = f'terminations/{args.pointer}.json'
    if args.pointer == 'website-release' and not (args.approved_by and args.approved_by.strip() and args.reason and args.reason.strip()):
        raise ValueError('Website selection/rollback requires --approved-by and --reason recording actual team authorization')
    if args.historical and args.pointer == 'latest-validated':
        raise ValueError('Historical replays cannot update latest-validated')
    # Read via the authenticated object store so CDN cache cannot hide a newer pointer.
    page = object_listing(args.bucket, key)
    keys = [item['Key'] for item in page.get('Contents', [])]
    if page['IsTruncated'] or page.get('CommonPrefixes') or any(not name.startswith(key) for name in keys):
        raise RuntimeError('Unexpected listing for selection pointer')
    old = read_pointer(args.bucket, key) if key in keys else None
    if args.pointer == 'latest-validated' and old is not None and old['as_of'] > selection['as_of']:
        raise ValueError('Refusing to move latest-validated backwards')
    selection['selected_at'] = datetime.now(timezone.utc).isoformat()
    if args.approved_by:
        selection['approved_by'] = args.approved_by
    if args.reason:
        selection['reason'] = args.reason
    audit = {'status': 'prepared', 'pointer': args.pointer, 'previous': old, 'selection': selection}
    print(json.dumps(audit, indent=2))
    if not args.apply:
        return audit
    if not args.record:
        raise ValueError('--apply requires a new local --record path')
    audit_path = Path(args.record)
    # Exclusive create: reusing a record must not replay an uncertain write.
    with audit_path.open('x') as output:
        json.dump(audit, output, indent=2)
    try:
        with tempfile.TemporaryDirectory(prefix='scimap-selection-') as tmp:
            history = Path(tmp) / 'audit.json'
            history.write_text(json.dumps(audit, indent=2) + '\n')
            aws('s3api', 'put-object', '--bucket', args.bucket, '--key', f'terminations/selections/{uuid.uuid4().hex}.json',
                '--body', history, '--content-type', 'application/json', '--if-none-match', '*', single_attempt=True)
            pointer = Path(tmp) / 'pointer.json'
            pointer.write_text(json.dumps(selection, indent=2) + '\n')
            audit['status'] = 'write_started'
            audit_path.write_text(json.dumps(audit, indent=2) + '\n')
            # Disable CLI retries too: a failed response may have followed a successful PUT.
            aws('s3api', 'put-object', '--bucket', args.bucket, '--key', key,
                '--body', pointer, '--content-type', 'application/json', '--cache-control', 'no-cache', single_attempt=True)
            if read_pointer(args.bucket, key) != selection:
                raise RuntimeError('Object-store pointer differs after write')
            public_url = f'{PUBLIC_BASE}/{key}?verify={uuid.uuid4().hex}'
            if json.loads(fetch(public_url)) != selection:
                raise RuntimeError('Public pointer verification failed')
        audit['status'] = 'selected'
    except BaseException:
        audit['status'] = 'unconfirmed' if audit['status'] == 'write_started' else 'failed_before_write'
        raise
    finally:
        audit_path.write_text(json.dumps(audit, indent=2) + '\n')
    return audit


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--upload-record', required=True)
    p.add_argument('--pointer', choices=['latest-validated', 'website-release'], required=True)
    p.add_argument('--bucket', default='scimap-data')
    p.add_argument('--apply', action='store_true')
    p.add_argument('--historical', action='store_true')
    p.add_argument('--approved-by')
    p.add_argument('--reason')
    p.add_argument('--record')
    return p.parse_args(argv)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, raise_interrupt)
    select(parse_args())
