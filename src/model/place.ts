/** The draft that a tab continues. `revision` is what the tab last saw of it, if there is one. */
export type Place = { page: string; revision?: string }

// A line break cannot occur in a URL, so this never matches another page.
const separator = '\n'
/** Where drafts of a page are kept: the second place is for another tab with the same page. */
export const draftKeys = (page: string) => [page, page + separator + 'second']
export const draftPage = (key: string) => key.split(separator)[0]
