export type Shadow = { color: string; x: number; y: number; blur: number; spread: number }

/** The computed colour has no paint in it. */
export const clear = (color: string) => /^rgba.*, 0\)$|\/ 0\)$/.test(color)

/** The shadows that a computed `filter` draws of everything in the element. */
export const dropped = (filter: string) =>
  [...filter.matchAll(/drop-shadow\(((?:[^()]|\([^)]*\))*)\)/g)].flatMap(([, one]) => shadows(one))

/** The shadows of a computed `box-shadow` or `text-shadow` that show, without those inside of a box. */
export const shadows = (value: string): Shadow[] =>
  value.split(/,(?![^(]*\))/).flatMap((one) => {
    const [x, y, blur = 0, spread = 0] = [...one.matchAll(/(-?[\d.e-]+)px/g)].map(([, size]) => +size)
    const color = one.replace(/-?[\d.e-]+px/g, '').trim()
    return y === undefined || one.includes('inset') || clear(color) ? [] : [{ color, x, y, blur, spread }]
  })
