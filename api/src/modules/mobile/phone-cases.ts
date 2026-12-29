// What `mobile.test.ts` needs to know about a file of phone routes, kept beside that file, so two people can add routes
// without editing the same list. Test data only: nothing in the api imports this.
export type PhoneCase = [
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  /** The whole path, starting with /m/v1. */
  url: string,
  body?: unknown,
];

export type PhoneCases = {
  /** `METHOD /m/v1/path/:id`, every route of the file. */
  routes: readonly string[];
  /** Each route asked by a client user about ANOTHER client project (`other`): the answer must be 404 (M22-05). */
  foreign: (other: string) => PhoneCase[];
  /** Routes that name no client project. They need their own test for who may ask. */
  noProject: readonly string[];
  /** Routes whose answer is narrower than the web's on purpose. The file's own test must prove what is left out. */
  narrowerResponse: readonly string[];
};

export const NO_CASES: PhoneCases = {
  routes: [],
  foreign: () => [],
  noProject: [],
  narrowerResponse: [],
};
