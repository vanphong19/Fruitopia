import { Prefab, resources } from 'cc';
import { RANDOM_FRUIT_ID, normalizeFruitId, resolveFruitNameFromAsset } from '../config/FruitCatalog';

export interface DiscoveredModelEntry {
    id: string;
    path: string;
    isOpt: boolean;
}

export interface ProgressiveLoadCallbacks {
    onProgress: (loaded: number, total: number) => void;
    onModelLoaded: (id: string, prefab: Prefab) => void;
    onPriorityReady: (discoveredIds: string[], loadedPrefabs: ReadonlyMap<string, Prefab>) => void;
    onAllComplete?: () => void;
}

const MAX_RETRIES = 2;
const BG_CONCURRENCY = 2;

/**
 * Progressive GLB Prefab loader for Fruitopia 2.0:
 * - Discovers all Prefab assets in `assets/resources/models/` without forcing all 10 GLBs upfront
 * - Deduplicates in-flight requests, caches loaded Prefabs, and bounds retries safely
 * - Loads priority heroes (selected + unlocked starters) first so Time-to-Ready drops sharply
 * - Streams remaining fruit GLBs in small background batches (2 at a time) without frame stalls
 */
export class FruitAssetLoader {
    private readonly _cache: Map<string, Prefab> = new Map();
    private readonly _inFlight: Map<string, Promise<Prefab | null>> = new Map();
    private readonly _entries: Map<string, DiscoveredModelEntry> = new Map();
    private _destroyed: boolean = false;
    private _priorityDone: boolean = false;

    public discoverModels(): DiscoveredModelEntry[] {
        this._entries.clear();
        const dirInfos = resources.getDirWithPath('models', Prefab);
        for (let i = 0; i < dirInfos.length; i++) {
            const info = dirInfos[i];
            if (!info || !info.path) continue;
            const rawName = resolveFruitNameFromAsset(info.path, '', '');
            const id = normalizeFruitId(rawName);
            if (!id || id === RANDOM_FRUIT_ID) continue;
            const isOpt = /[-_\s]opt$/i.test(rawName.replace(/\.prefab$/i, ''));
            const prev = this._entries.get(id);
            if (!prev || (isOpt && !prev.isOpt)) {
                this._entries.set(id, { id, path: info.path, isOpt });
            }
        }
        return Array.from(this._entries.values()).sort((a, b) => a.id.localeCompare(b.id));
    }

    public get isPriorityReady(): boolean {
        return this._priorityDone;
    }

    public get loadedPrefabs(): ReadonlyMap<string, Prefab> {
        return this._cache;
    }

    public startProgressiveLoad(priorityIds: readonly string[], callbacks: ProgressiveLoadCallbacks): void {
        const discovered = this.discoverModels();
        const allIds = discovered.map((e) => e.id);

        if (discovered.length === 0) {
            this._priorityDone = true;
            callbacks.onPriorityReady([], this._cache);
            callbacks.onAllComplete?.();
            return;
        }

        const prioritySet = new Set<string>();
        for (const raw of priorityIds) {
            const id = normalizeFruitId(raw);
            if (id && this._entries.has(id)) {
                prioritySet.add(id);
            }
        }
        // Guarantee at least 3 starter fruits in priority tier so initial arena & carousel look lush
        for (let i = 0; i < discovered.length && prioritySet.size < Math.min(3, discovered.length); i++) {
            prioritySet.add(discovered[i].id);
        }

        const priorityList: DiscoveredModelEntry[] = [];
        const backgroundList: DiscoveredModelEntry[] = [];
        for (const entry of discovered) {
            if (prioritySet.has(entry.id)) {
                priorityList.push(entry);
            } else {
                backgroundList.push(entry);
            }
        }

        const loadPriority = async () => {
            // Use a single batched resources.load(paths[], Prefab) so Cocos merges shared bundle requests
            const priorityPaths = priorityList.map((e) => e.path);
            await new Promise<void>((resolve) => {
                resources.load(
                    priorityPaths,
                    Prefab,
                    (finished, total) => {
                        if (this._destroyed) return;
                        callbacks.onProgress(finished, Math.max(1, total));
                    },
                    (err, assets) => {
                        if (this._destroyed) {
                            resolve();
                            return;
                        }
                        if (!err && assets) {
                            for (let i = 0; i < priorityList.length; i++) {
                                const entry = priorityList[i];
                                const prefab = assets[i];
                                if (prefab) {
                                    this._cache.set(entry.id, prefab);
                                    callbacks.onModelLoaded(entry.id, prefab);
                                }
                            }
                        }
                        resolve();
                    }
                );
            });
            if (this._destroyed) return;
            // Fallback retry for any priority asset that failed in the batch
            for (const entry of priorityList) {
                if (!this._cache.has(entry.id)) {
                    const prefab = await this.loadSingle(entry.id);
                    if (!this._destroyed && prefab) {
                        callbacks.onModelLoaded(entry.id, prefab);
                    }
                }
            }
            if (this._destroyed) return;
            this._priorityDone = true;
            callbacks.onPriorityReady(allIds, this._cache);

            // Stream remaining GLB models cleanly in bounded background batches of 2
            await this._loadBackgroundQueue(backgroundList, callbacks);
            if (!this._destroyed) {
                callbacks.onAllComplete?.();
            }
        };

        void loadPriority();
    }

    public loadSingle(id: string): Promise<Prefab | null> {
        const cached = this._cache.get(id);
        if (cached) return Promise.resolve(cached);

        const existing = this._inFlight.get(id);
        if (existing) return existing;

        const entry = this._entries.get(id);
        if (!entry) return Promise.resolve(null);

        const promise = this._loadWithRetry(entry.path, MAX_RETRIES).then((prefab) => {
            this._inFlight.delete(id);
            if (!this._destroyed && prefab) {
                this._cache.set(id, prefab);
            }
            return prefab;
        });

        this._inFlight.set(id, promise);
        return promise;
    }

    private _loadWithRetry(path: string, retriesLeft: number): Promise<Prefab | null> {
        return new Promise((resolve) => {
            if (this._destroyed) {
                resolve(null);
                return;
            }
            resources.load(path, Prefab, (err, asset) => {
                if (this._destroyed) {
                    resolve(null);
                    return;
                }
                if (!err && asset) {
                    resolve(asset);
                    return;
                }
                if (retriesLeft > 0) {
                    setTimeout(() => {
                        this._loadWithRetry(path, retriesLeft - 1).then(resolve);
                    }, 180);
                } else {
                    resolve(null);
                }
            });
        });
    }

    private async _loadBackgroundQueue(
        queue: readonly DiscoveredModelEntry[],
        callbacks: ProgressiveLoadCallbacks
    ): Promise<void> {
        let idx = 0;
        const runWorker = async () => {
            while (!this._destroyed && idx < queue.length) {
                const entry = queue[idx++];
                const prefab = await this.loadSingle(entry.id);
                if (!this._destroyed && prefab) {
                    callbacks.onModelLoaded(entry.id, prefab);
                }
            }
        };
        const workers: Promise<void>[] = [];
        const count = Math.min(BG_CONCURRENCY, queue.length);
        for (let w = 0; w < count; w++) {
            workers.push(runWorker());
        }
        await Promise.all(workers);
    }

    public destroy(): void {
        this._destroyed = true;
        this._inFlight.clear();
        this._cache.clear();
        this._entries.clear();
    }
}
