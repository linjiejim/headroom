import { formatDuration } from "@/lab/format"

/*
 * Tables on the reference page that are computed rather than typed, so no number in them can be a typo.
 */

const NINES = [0.99, 0.995, 0.999, 0.9995, 0.9999, 0.99999]
const SPANS: [string, number][] = [
  ["每年", 365 * 86400],
  ["每月（30 天）", 30 * 86400],
  ["每周", 7 * 86400],
  ["每天", 86400],
]

/** How long a service may be down per year, month, week and day at each availability. */
export function NinesTable() {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>可用性</th>
            {SPANS.map(([name]) => (
              <th key={name}>{name}最多停</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {NINES.map((a) => (
            <tr key={a}>
              <td className="tabular">{`${Number((a * 100).toFixed(3))}%`}</td>
              {SPANS.map(([name, seconds]) => (
                <td key={name} className="tabular">
                  {formatDuration((1 - a) * seconds)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
