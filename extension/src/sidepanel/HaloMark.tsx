// Owner: A. The AgentHalo mark (app icon), with the halo colour showing the protection state.
export type HaloState = "protected" | "confirm" | "blocked" | "frozen" | "off";

const HALO: Record<HaloState, { color: string; label: string }> = {
  protected: { color: "#F5B700", label: "Protected" },
  confirm:   { color: "#B26B00", label: "Needs your approval" },
  blocked:   { color: "#C4232F", label: "Attack blocked" },
  frozen:    { color: "#2C5FD6", label: "Agent frozen" },
  off:       { color: "#D5DAE3", label: "Protection off" },
};
export const haloLabel = (s: HaloState) => HALO[s];

export function HaloMark({ state = "protected", size = 34 }: { state?: HaloState; size?: number }) {
  const { color } = HALO[state];
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-label={HALO[state].label} role="img">
      <rect width="1024" height="1024" rx="236" fill={state === "off" ? "#8A93A6" : "#0B1B3A"} />
      <ellipse cx="512" cy="322" rx="248" ry="90" fill="none" stroke={color} strokeWidth="60"
        strokeDasharray={state === "frozen" ? "150 80" : undefined} />
      <rect x="292" y="467" width="440" height="408" rx="137" fill="#F7F8FA" />
    </svg>
  );
}
