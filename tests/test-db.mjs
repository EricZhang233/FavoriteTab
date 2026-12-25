import { pathToFileURL } from 'node:url';
const override = process.env.FAVORITETAB_TEST_IDB;
await import(override ? pathToFileURL(override) : 'fake-indexeddb/auto');
export async function resetDatabase() {
    const { transaction } = await import('../shared/database.js');
    await transaction(['settings', 'queue', 'recent', 'icons'], 'readwrite', (...stores) => {
        for (const store of stores) store.clear();
    });
}
