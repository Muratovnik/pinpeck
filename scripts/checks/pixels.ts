import { checkPixels } from '#scripts/check-pixels.ts'
import type { Context } from '#scripts/check-context.ts'

export const check = ({ browser }: Context) => checkPixels(browser.browser()!)
