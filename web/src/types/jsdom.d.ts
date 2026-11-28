declare module 'jsdom' {
  type TestWindow = {
    fetch: typeof fetch;
    navigator: Navigator;
    document: Document;
    Response: typeof globalThis.Response;
    HTMLFormElement: typeof HTMLFormElement;
    HTMLInputElement: typeof HTMLInputElement;
  };

  export class VirtualConsole {
    on(event: string, handler: (error: unknown) => void): void;
  }

  export class JSDOM {
    constructor(
      html?: string,
      options?: {
        url?: string;
        runScripts?: 'dangerously';
        resources?: { interceptors: unknown[] };
        virtualConsole?: VirtualConsole;
        pretendToBeVisual?: boolean;
        beforeParse?: (window: TestWindow) => void;
      },
    );
    window: TestWindow;
  }

  export function requestInterceptor(
    fn: (request: { url: string }) => Response | undefined,
  ): unknown;
}
