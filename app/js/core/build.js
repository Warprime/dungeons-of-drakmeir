// The version of the code that is actually running. tools/stamp_version.py adds ?v=<version> to
// every module import, so this file's own address carries it. The data files are always fetched
// fresh, but the code can come from a browser cache (or an installed copy), so the two can differ:
// the title screen shows a banner then, and Copy report names both.

export const BUILD = new URL(import.meta.url).searchParams.get('v') ?? 'dev';

// True when a newer build's data is loaded under older code: the page needs a reload.
export const isStale = (dataVersion) => BUILD !== 'dev' && BUILD !== dataVersion;
