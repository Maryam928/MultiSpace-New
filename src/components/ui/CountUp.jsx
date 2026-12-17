/**
 * Shows a count. Numbers used to count up from 0 on first view; they now appear at once,
 * which reads calmer and more trustworthy. Kept as a component so callers stay unchanged.
 */
export default function CountUp({ value }) {
  const text = String(value ?? '');
  return <span className="tabular-nums">{text}</span>;
}
