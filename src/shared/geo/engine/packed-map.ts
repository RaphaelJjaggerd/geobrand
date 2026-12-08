/** The shape of public/map's file: written by the map build, read by the engine. */
export type PackedMap = {
  W: number
  H: number
  top: number
  bottom: number
  C: [country: string, path: string][]
  R: [country: string, region: string, type: string, path: string][]
  O: string[]
}
