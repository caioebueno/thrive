// Feather icons, 2px stroke.
type P = { size?: number };
const base = (size: number) => ({
  width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
});
export const AlertCircle = ({ size = 16 }: P) => (
  <svg {...base(size)}><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
);
export const Check = ({ size = 16 }: P) => (
  <svg {...base(size)}><polyline points="20 6 9 17 4 12" /></svg>
);
