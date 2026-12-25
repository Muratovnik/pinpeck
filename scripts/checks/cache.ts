import assert from 'node:assert/strict'
import type { Context } from '#scripts/check-context.ts'

export async function check({ worker }: Context) {
  const cacheState = await worker.evaluate(async () => {
    const request = indexedDB.open('pinpeck')
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction(['cache', 'pending', 'drafts'], 'readwrite')
    const old = { updated: '2000-01-01T00:00:00.000Z', page: 'http://localhost/old' }
    tx.objectStore('cache').put(old, 'synced')
    tx.objectStore('cache').put(old, 'offline')
    tx.objectStore('pending').put({ id: 'offline', note: old, updated: old.updated }, 'offline')
    tx.objectStore('drafts').put({ comment: 'draft' }, old.page)
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    const read = (store: string, key: string) =>
      new Promise<boolean>((resolve, reject) => {
        const get = db.transaction(store).objectStore(store).getKey(key)
        get.onsuccess = () => resolve(get.result !== undefined)
        get.onerror = () => reject(get.error)
      })
    const alarm = await chrome.alarms.get('prune-synced-cache')
    if (!alarm?.periodInMinutes) throw Error('Missing cache cleanup alarm')
    await chrome.alarms.create(alarm.name, { when: Date.now() + 10 })
    for (let i = 0; i < 50 && (await read('cache', 'synced')); i++)
      await new Promise((r) => setTimeout(r, 50))
    const result = await Promise.all([
      read('cache', 'synced'),
      read('cache', 'offline'),
      read('pending', 'offline'),
      read('drafts', old.page),
    ])
    db.close()
    return result
  })
  assert.deepEqual(cacheState, [false, true, true, true])
}
