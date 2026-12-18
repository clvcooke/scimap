import states from '@/data/archive-2026/table_states.json'
import counties from '@/data/archive-2026/table_counties.json'
import districts from '@/data/archive-2026/table_districts.json'
import FundingTable from './FundingTable'

export default function ArchivedFundingTable() {
  return <FundingTable rows={{ states, counties, districts }} />
}
