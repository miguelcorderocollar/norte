// Norte's mark and wordmark. The paths come from design/brand/ (see docs/brand.md); regenerate there, then paste here.
const MARK = "M51.68 4.03Q57.87 51.74 80 56Q54 61 50 84Q46 61 20 56Q42.13 51.74 48.32 4.03A46 46 0 1 0 51.68 4.03Z"
const WORD = "M7.5 0V-51.1H22.5V-46.4Q25 -49.4 28.5 -50.8Q32 -52.3 36.5 -52.3Q44.6 -52.3 49.4 -47.2Q54.1 -42.2 54.1 -33.5V0H39.1V-26.1Q39.1 -32.5 37.3 -35.2Q35.6 -37.8 31.2 -37.8Q26.7 -37.8 24.6 -35.1Q22.5 -32.3 22.5 -26.3V0ZM85.8 1.2Q74.8 1.2 68.5 -5.9Q62.1 -13.1 62.1 -25.5Q62.1 -33.7 65 -39.7Q67.9 -45.8 73.2 -49Q78.6 -52.3 85.8 -52.3Q93 -52.3 98.3 -49Q103.6 -45.8 106.4 -39.8Q109.3 -33.8 109.3 -25.5Q109.3 -17.2 106.5 -11.2Q103.7 -5.2 98.4 -2Q93.1 1.2 85.8 1.2ZM85.8 -13.3Q90 -13.3 92.2 -16.5Q94.4 -19.7 94.4 -25.5Q94.4 -31.4 92.1 -34.6Q89.8 -37.8 85.8 -37.8Q81.8 -37.8 79.4 -34.5Q77.1 -31.2 77.1 -25.5Q77.1 -19.8 79.4 -16.6Q81.8 -13.3 85.8 -13.3ZM117.8 0V-51.1H132.8V-46.4Q134 -48.8 136.9 -50.5Q139.9 -52.3 142.6 -52.3Q148.6 -52.3 152.6 -47.8L150.6 -34.2Q148.3 -36.2 146.2 -37.1Q144.2 -37.9 141.6 -37.9Q138.8 -37.9 136.8 -36.7Q134.9 -35.5 133.8 -33.1Q132.8 -30.8 132.8 -27.4V0ZM174.6 1.2Q168 1.2 164.7 -2.3Q161.5 -5.8 161.5 -12.9V-37.9H154.6V-51.1H161.5V-65.1L176.4 -72.2V-51.1H187.3V-37.9H176.4V-14.7Q176.4 -13.2 177.2 -12.4Q178 -11.6 179.6 -11.6Q183.4 -11.6 188 -13.6L186.3 -1.1Q183.9 0 181 0.6Q178.2 1.2 174.6 1.2ZM217.4 1.2Q209.8 1.2 204.3 -2Q198.8 -5.2 195.9 -11.2Q193 -17.2 193 -25.6Q193 -33.8 196 -39.8Q198.9 -45.8 204.4 -49Q209.9 -52.3 217.4 -52.3Q223.9 -52.3 229.1 -49.7Q234.3 -47.1 237.4 -41.7Q240.5 -36.3 240.5 -28.1Q240.5 -26.7 240.4 -24.6Q240.4 -22.6 240.1 -20.5H207.6Q207.6 -17.8 208.8 -15.7Q210 -13.7 212.2 -12.6Q214.4 -11.5 217.4 -11.5Q221.3 -11.5 223.9 -12.8Q226.6 -14 229 -16.9L237.6 -8.3Q234 -4 229.1 -1.4Q224.1 1.2 217.4 1.2ZM207.8 -31.7H226.2Q225.8 -34.4 224.7 -36.1Q223.5 -37.9 221.6 -38.7Q219.7 -39.6 217 -39.6Q213.3 -39.6 210.8 -37.5Q208.3 -35.4 207.8 -31.7Z"

/** The mark: a compass disc with the sparkle cut out; the north ray breaks the rim. Uses the brand colour unless told otherwise. */
export function Mark({ className, mono }: { className?: string; mono?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <path d={MARK} fill={mono ? "currentColor" : "var(--brand)"} />
    </svg>
  )
}

/** Mark and lowercase wordmark. Set the height with a class; the width follows. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 368 100" className={className} role="img" aria-label="Norte">
      <path d={MARK} fill="var(--brand)" />
      <path d={WORD} transform="translate(122 79.5)" fill="currentColor" />
    </svg>
  )
}
