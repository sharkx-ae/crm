'use server';

import { qualificationResponse, saveQualificationRequest } from '../../contracts/qualification.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

export const saveQualification = defineAction(
  {
    input: saveQualificationRequest,
    action: (i) => ({ action: 'qualification.manage', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(qualificationResponse, `/projects/${input.projectId}/qualification`, {
      method: 'PUT',
      body: input,
    }),
);
