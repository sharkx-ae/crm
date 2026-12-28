// What a screen does when a call fails (M23-21). The first load, or a load for another key, that fails shows the error
// page. A REFRESH that fails (a pull to refresh, or the quiet refresh after a save) must not throw away what is already
// on screen: the content stays and the person is told it could not be refreshed.
export type LoadStatus = 'loading' | 'ready' | 'error';

export const onLoadFailure = (current: LoadStatus, refreshing: boolean): 'keep' | 'show' =>
  refreshing && current === 'ready' ? 'keep' : 'show';
