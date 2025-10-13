// shared_storage.js - central localStorage fallback helpers used by content/popup contexts
(function () {
    const STORAGE_PREFIX = (typeof globalThis !== 'undefined' && globalThis.etr_constants && globalThis.etr_constants.STORAGE_PREFIX) ? globalThis.etr_constants.STORAGE_PREFIX : 'etranslate:';

    function storageGetFallbackImpl(keys, callback) {
        try {
            const result = {};
            if (typeof localStorage === 'undefined') {
                if (Array.isArray(keys)) {
                    keys.forEach((key) => { result[key] = undefined; });
                } else if (typeof keys === 'object' && keys !== null) {
                    Object.keys(keys).forEach((key) => { result[key] = keys[key]; });
                } else if (typeof keys === 'string') {
                    result[keys] = undefined;
                }
                setTimeout(() => callback(result), 0);
                return;
            }

            const readKey = (key, defaultValue) => {
                try {
                    const raw = localStorage.getItem(STORAGE_PREFIX + key);
                    if (raw == null) return defaultValue;
                    try { return JSON.parse(raw); } catch (e) { return raw; }
                } catch (err) {
                    console.warn('shared_storage: localStorage read failed:', key, err);
                    return defaultValue;
                }
            };

            if (Array.isArray(keys)) {
                keys.forEach((key) => { result[key] = readKey(key, undefined); });
            } else if (typeof keys === 'string') {
                result[keys] = readKey(keys, undefined);
            } else if (keys && typeof keys === 'object') {
                Object.keys(keys).forEach((key) => { result[key] = readKey(key, keys[key]); });
            }

            setTimeout(() => callback(result), 0);
        } catch (err) {
            console.warn('shared_storage: fallback read failed:', err);
            setTimeout(() => callback({}), 0);
        }
    }

    function storageSetFallbackImpl(obj, callback) {
        try {
            if (typeof localStorage !== 'undefined') {
                Object.keys(obj).forEach((key) => {
                    try {
                        localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(obj[key]));
                    } catch (err) {
                        try { localStorage.setItem(STORAGE_PREFIX + key, String(obj[key])); } catch (e) { /* ignore */ }
                    }
                });
            }
        } catch (err) {
            console.warn('shared_storage: fallback write failed:', err);
        } finally {
            if (typeof callback === 'function') setTimeout(callback, 0);
        }
    }

    function storageRemoveFallbackImpl(keys, callback) {
        try {
            if (typeof localStorage !== 'undefined') {
                (Array.isArray(keys) ? keys : [keys]).forEach((key) => {
                    try { localStorage.removeItem(STORAGE_PREFIX + key); } catch (err) { /* ignore */ }
                });
            }
        } catch (err) {
            console.warn('shared_storage: fallback remove failed:', err);
        } finally {
            if (typeof callback === 'function') setTimeout(callback, 0);
        }
    }

    // expose on window so both content scripts and extension pages can use it
    try {
        if (typeof window !== 'undefined') {
            window.etr_shared_storage = window.etr_shared_storage || {};
            window.etr_shared_storage.storageGetFallback = storageGetFallbackImpl;
            window.etr_shared_storage.storageSetFallback = storageSetFallbackImpl;
            window.etr_shared_storage.storageRemoveFallback = storageRemoveFallbackImpl;
        }
    } catch (e) { /* ignore on non-window contexts */ }
})();
