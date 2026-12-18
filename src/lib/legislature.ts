import legislatureData from '@/data/legislators.json'

interface Rep {
  name: string
  party: string
}

interface Senators {
  junior: { name: string; party: string }
  senior: { name: string; party: string }
}

export interface Legislature {
  reps: Record<string, Rep>
  sens: Record<string, Senators>
}

export function getHouseRep(district: string, data: Legislature = legislatureData): Rep | null {
  return data.reps[district] ?? null
}

export function getSenatorsList(
  stateCode: string,
  data: Legislature = legislatureData,
): { name: string; party: string }[] {
  const senators = data.sens[stateCode]
  if (!senators) return []
  return [senators.junior, senators.senior]
}

export function formatPoliticianName(name?: string, party?: string): string {
  if (!name?.trim()) return 'Vacant Seat'
  const suffix = party?.startsWith('Republican')
    ? '(R)'
    : party?.startsWith('Democrat')
      ? '(D)'
      : '(I)'
  return `${name.replace('""', '"').replace('""', '"')} ${suffix}`
}
