// Owner: A. The AgentHalo mark (app icon), with the halo colour showing the protection state.
export type HaloState = "protected" | "confirm" | "blocked" | "frozen" | "off";

const HALO: Record<HaloState, { color: string; label: string }> = {
  protected: { color: "#F5B700", label: "Protected" },
  confirm:   { color: "#F08C00", label: "Needs you" },
  blocked:   { color: "#E11D2E", label: "Attack blocked" },
  frozen:    { color: "#E11D2E", label: "Agent frozen" },
  off:       { color: "#6B7280", label: "Protection off" },
};
export const haloLabel = (s: HaloState) => HALO[s];

export function HaloMark({ state = "protected", size = 34 }: { state?: HaloState; size?: number }) {
  const { color } = HALO[state];
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-label={HALO[state].label} role="img">
      <rect x="16" y="16" width="992" height="992" rx="226" fill={state === "off" ? "#1C2D52" : "#0B1B3A"} stroke="#2E3F66" strokeWidth="32" />
      <ellipse cx="512" cy="322" rx="248" ry="90" fill="none" stroke={color} strokeWidth="60"
        strokeDasharray={state === "frozen" ? "150 80" : undefined} />
      <rect x="292" y="467" width="440" height="408" rx="137" fill={state === "off" ? "#6B7280" : "#F7F8FA"} />
    </svg>
  );
}
