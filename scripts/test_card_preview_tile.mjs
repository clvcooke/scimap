import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkTile, TileConflict } from '../src/lib/card-preview-tile.ts'

const table = {
  nih_econ_loss: 10,
  nsf_econ_loss: 20,
  total_econ_loss: 30,
  nih_jobs_lost: 1,
  nsf_jobs_lost: 2,
  total_jobs_lost: 3,
}
const losses = {
  econ_budg_NIH_cuts: 10,
  econ_budg_NSF_cuts: 20,
  econ_budg_total_cuts: 30,
  jobs_budg_NIH_cuts: 1,
  jobs_budg_NSF_cuts: 2,
  jobs_budg_total_cuts: 3,
}

test('CA-20 dollars and Colorado jobs can round across a Float32 midpoint', () => {
  for (const [field, target, key, column, raw, rounded, outside] of [
    ['GEOID', '620', 'econ_budg_NSF_cuts', 'nsf_econ_loss', 6026464.74837552, 6026464.75, 6026464],
    [
      'state',
      'CO',
      'jobs_budg_NSF_cuts',
      'nsf_jobs_lost',
      3647.11876134484,
      3647.1188,
      3647.118408203125,
    ],
  ]) {
    const values = new Float32Array([raw])
    const polygons = {
      featureIds: { value: [0] },
      properties: [{ ...losses, [field]: target }],
      numericProps: { [key]: { value: values } },
    }
    const check = () => checkTile(polygons, field, target, { ...table, [column]: rounded }, [])
    assert.equal(check(), true)
    values[0] = outside
    assert.throws(check, TileConflict)
  }
})

test('district checks all six MVT properties at the selected feature’s vertex offset', () => {
  const polygons = {
    featureIds: { value: [0, 0, 1, 1] },
    properties: [{}, {}],
    numericProps: { GEOID: { value: [102, 102, 101, 101] } },
  }
  for (const [key, loss] of Object.entries(losses)) {
    polygons.numericProps[key] = { value: new Float32Array([0, 0, loss, loss]) }
  }
  const check = () => checkTile(polygons, 'GEOID', '101', table, [])
  assert.equal(check(), true)
  assert.equal(checkTile(polygons, 'GEOID', '103', table, []), false)
  for (const key of Object.keys(losses)) {
    polygons.numericProps[key].value[2]++
    assert.throws(check, new RegExp(key))
    polygons.numericProps[key].value[2]--
  }
  polygons.numericProps.no_data = { value: [0, 0, 1, 1] }
  assert.throws(check, /no_data/)
})

test('only selected district fragments contribute supplied roster fields, including conflicts', () => {
  const attribution = []
  const polygons = {
    featureIds: { value: [0, 1, 1, 2] },
    numericProps: {},
    properties: [
      { GEOID: 102, rep_name: 'Neighbor' },
      { ...losses, GEOID: 101, rep_name: 'A. Smith', pol_party: 'Democrat' },
      { ...losses, GEOID: '0101', pol_party: 'Republican' },
    ],
  }
  assert.equal(checkTile(polygons, 'GEOID', '101', table, attribution), true)
  assert.deepEqual(attribution, [
    ['name', 'A. Smith'],
    ['party', 'Democrat'],
    ['party', 'Republican'],
  ])
})

test('state overview rejects conflicting fragments even after a matching state', () => {
  const state = { state: 'AL', ...losses }
  const polygons = {
    featureIds: { value: [0, 1] },
    numericProps: {},
    properties: [state, { ...state }],
  }
  const check = () => checkTile(polygons, 'state', 'AL', table, [])
  assert.equal(check(), true)
  polygons.properties[1].no_data = '1'
  assert.throws(check, /no_data/)
  delete polygons.properties[1].no_data
  delete polygons.properties[1].jobs_budg_total_cuts
  assert.throws(check, /jobs_budg_total_cuts/)
})
