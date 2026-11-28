// Owner: A. The AgentHalo mark (app icon), with the halo colour showing the protection state.
export type HaloState = "protected" | "confirm" | "blocked" | "frozen" | "off";

const HALO: Record<HaloState, { color: string; label: string }> = {
  protected: { color: "#3DDC5F", label: "Protected" },
  confirm:   { color: "#E0A94A", label: "Needs your approval" },
  blocked:   { color: "#FF5C5C", label: "Attack blocked" },
  frozen:    { color: "#5EA2FF", label: "Agent frozen" },
  off:       { color: "#3A4147", label: "Protection off" },
};
export const haloLabel = (s: HaloState) => HALO[s];

export function HaloMark({ state = "protected", size = 34 }: { state?: HaloState; size?: number }) {
  const { color } = HALO[state];
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-label={HALO[state].label} role="img">
      <rect width="1024" height="1024" rx="236" fill="#121517" stroke="#262B2F" strokeWidth="24" />
      <ellipse cx="512" cy="322" rx="248" ry="90" fill="none" stroke={color} strokeWidth="60"
        strokeDasharray={state === "frozen" ? "150 80" : undefined} />
      <rect x="292" y="467" width="440" height="408" rx="137" fill="#F7F8FA" />
    </svg>
  );
}
