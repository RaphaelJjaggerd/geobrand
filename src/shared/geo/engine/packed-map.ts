/** The shape of public/map's files: written by the map build, read by the engine. */
export type PackedRegions = [country: string, region: string, type: string, path: string][]
/** The main file: outlines, no regions (R is empty). The regions are a second file. */
export type PackedMap = {
  W: number
  H: number
  top: number
  bottom: number
  C: [country: string, path: string][]
  R: PackedRegions
  O: string[]
}
