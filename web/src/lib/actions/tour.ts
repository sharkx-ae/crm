'use server';

import { z } from 'zod';
import { okResponse } from '../../contracts/auth.ts';
import { tourProgressInput, tourState } from '../../contracts/tour.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

const saveTourRequest = tourProgressInput.extend({
  tourId: z.string().min(1).max(64),
});

const resetTourRequest = z.object({
  userId: z.uuid(),
  tourId: z.string().min(1).max(64),
});

// `tour.manage_own` is the caller's own row (no project). The api enforces it again.
export const saveTourProgress = defineAction(
  { input: saveTourRequest, action: 'tour.manage_own' },
  async ({ input }) => {
    const { tourId, ...body } = input;
    return apiCall(tourState, `/me/tours/${encodeURIComponent(tourId)}`, {
      method: 'PUT',
      body,
    });
  },
);

export const resetUserTour = defineAction(
  { input: resetTourRequest, action: 'tour.reset' },
  async ({ input }) =>
    apiCall(okResponse, `/users/${input.userId}/tours/${encodeURIComponent(input.tourId)}/reset`, {
      method: 'POST',
      body: {},
    }),
);
