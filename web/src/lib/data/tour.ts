import { cache } from 'react';
import type { TourState } from '../../contracts/tour.ts';
import { tourStatesResponse } from '../../contracts/tour.ts';
import { apiCall } from '../api/client.ts';

/**
 * The signed-in person's tour rows. `null` means the read failed: the shell stays quiet rather than
 * starting a tour it cannot remember.
 */
export const getMyTours = cache(async (): Promise<TourState[] | null> => {
  try {
    const res = await apiCall(tourStatesResponse, '/me/tours');
    return res.tours;
  } catch {
    return null;
  }
});
