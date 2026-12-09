// Whether a user has Plus (PRD §3.4). The one check anywhere.
// Stub until 5.1 adds entitlements: nobody has Plus yet, so it ignores both arguments.
export const isPlus: (entitlements: readonly unknown[], now: Date) => boolean = () => false
