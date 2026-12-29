// A stand-in for expo-file-system, for tests only: files are addresses in a set, a folder exists while something is in it.
//   vi.mock('expo-file-system', async () => (await import('../testing/files.ts')).fakeFileSystem);

export const disk = {
  cache: 'file:///app/cache/',
  files: new Set<string>(),
  /** Addresses that cannot be deleted. */
  locked: new Set<string>(),
  /** What was written, per file. */
  text: new Map<string, string>(),
  reset(cache = 'file:///app/cache/') {
    disk.cache = cache;
    disk.files.clear();
    disk.locked.clear();
    disk.text.clear();
  },
};

const slash = (uri: string) => (uri.endsWith('/') ? uri : `${uri}/`);
const join = (parts: (string | { uri: string })[]) =>
  parts.map((p) => (typeof p === 'string' ? p : p.uri)).reduce((a, b) => (b ? slash(a) + b : a));

class Item {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(parts);
  }
  get name() {
    return this.uri.replace(/\/$/, '').split('/').pop() ?? '';
  }
  create() {}
}
class File extends Item {
  get exists() {
    return disk.files.has(this.uri);
  }
  override create() {
    disk.files.add(this.uri);
    disk.text.set(this.uri, '');
  }
  write(text: string) {
    disk.text.set(this.uri, (disk.text.get(this.uri) ?? '') + text);
  }
  delete() {
    if (disk.locked.has(this.uri)) throw new Error('locked');
    if (!disk.files.delete(this.uri)) throw new Error('no such file');
  }
}
class Directory extends Item {
  constructor(...parts: (string | { uri: string })[]) {
    super(...parts);
    this.uri = slash(this.uri);
  }
  get inside() {
    return [...disk.files].filter((f) => f.startsWith(this.uri));
  }
  get exists() {
    return this.inside.length > 0;
  }
  list() {
    if (!this.exists) throw new Error('no such folder');
    const names = new Set(this.inside.map((f) => f.slice(this.uri.length).split('/')));
    return [...names].map(([name, ...rest]) =>
      rest.length > 0 ? new Directory(this, name ?? '') : new File(this, name ?? ''),
    );
  }
  delete() {
    if (disk.locked.has(this.uri)) throw new Error('locked');
    if (!this.exists) throw new Error('no such folder');
    for (const f of this.inside) disk.files.delete(f);
  }
}

export const fakeFileSystem = {
  Directory,
  File,
  Paths: {
    get cache() {
      return new Directory(disk.cache);
    },
  },
};
