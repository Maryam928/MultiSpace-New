import { useTheme } from '../../contexts/ThemeContext';

/** Axis, grid and tooltip colors for Recharts that follow the current theme. */
export function useChartTheme() {
  const { resolved } = useTheme();
  const dark = resolved === 'dark';
  return {
    axis: dark ? '#9b9bb0' : '#6f6f86',
    grid: dark ? '#26263a' : '#efeff5',
    tooltip: {
      contentStyle: {
        background: dark ? '#1d1d2e' : '#ffffff',
        border: `1px solid ${dark ? '#3c3c50' : '#e3e3ec'}`,
        borderRadius: 14,
        boxShadow: '0 12px 32px -8px rgb(76 29 149 / 0.18)',
        fontSize: 12,
        color: dark ? '#efeff5' : '#26263a',
      },
      labelStyle: { fontWeight: 600, marginBottom: 4 },
      cursor: { fill: dark ? 'rgb(139 92 246 / 0.08)' : 'rgb(139 92 246 / 0.06)' },
    },
  };
}
