import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

export function LabTrendChart({ labs = [] }) {
  const hba1cPoints = labs
    .filter((l) => (l.name || '').toLowerCase().includes('a1c') && l.event_date && !Number.isNaN(parseFloat(l.value)))
    .map((l) => ({
      date: l.event_date,
      value: parseFloat(l.value),
      label: `${l.value} ${l.unit || '%'}`,
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

  if (hba1cPoints.length < 2) return null

  return (
    <section className="print-card rounded-[22px] border border-[#DCD5B9] bg-[#FFFDF5] p-5 shadow-card">
      <h3 className="font-display text-sm font-bold text-[#1525A8]">HbA1c Trend Over Time (%)</h3>
      <div className="mt-4 h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={hba1cPoints} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E8E3CC" vertical={false} />
            <XAxis dataKey="date" tick={{ fill: '#535775', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis domain={['auto', 'auto']} tick={{ fill: '#535775', fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={{
                borderRadius: '12px',
                border: '1px solid #DCD5B9',
                backgroundColor: '#FFFDF5',
                fontSize: '12px',
              }}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke="#1525A8"
              strokeWidth={2.5}
              dot={{ r: 4, fill: '#B91C1C', stroke: '#FFFDF5', strokeWidth: 1.5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
