import states from '@/data/archive-2026/table_fy27_states.json'
import counties from '@/data/archive-2026/table_fy27_counties.json'
import districts from '@/data/archive-2026/table_fy27_districts.json'
import FY27BudgetTable from './FY27BudgetTable'

export default function ArchivedFY27Table() {
  return <FY27BudgetTable rows={{ states, counties, districts }} />
}
