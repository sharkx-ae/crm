type Catalog = { readonly [key: string]: string | Catalog };

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type Params = Record<string, string | number>;

/** `t('shell.tabs.leads')`. Keys are typed from the catalog, so a typo is a compile error; a key missing at run time throws. */
export function createTranslator<C extends Catalog>(catalog: C) {
  return (key: Leaves<C>, params?: Params): string => {
    let node: string | Catalog | undefined = catalog;
    for (const part of (key as string).split('.')) {
      node = typeof node === 'object' ? node[part] : undefined;
    }
    if (typeof node !== 'string') throw new Error(`Missing message: ${key}`);
    return params
      ? node.replace(/\{(\w+)\}/g, (m, name: string) => String(params[name] ?? m))
      : node;
  };
}
