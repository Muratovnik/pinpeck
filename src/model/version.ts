declare const __PINPECK_VERSION__: string

/** After an update a page runs the new files with the worker that Chrome has not reloaded yet. */
export const workerIsOlder = () => chrome.runtime.getManifest().version !== __PINPECK_VERSION__
