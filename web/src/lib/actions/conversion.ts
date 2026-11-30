'use server';

import { z } from 'zod';
import { leadStatus } from '../../contracts/common.ts';
import { conversionMappingRow, saveConversionMappingRequest } from '../../contracts/conversion.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

const saveMappingInput = saveConversionMappingRequest.extend({
  projectId: z.uuid(),
  status: leadStatus,
});

/** One status row of the mapping table (F11b). Staff only: the api answers 403/404 to anyone else. */
export const saveConversionMapping = defineAction(
  {
    input: saveMappingInput,
    action: (i) => ({ action: 'conversion.manage', projectId: i.projectId }),
  },
  async ({ input }) => {
    const { projectId, status, ...body } = input;
    return apiCall(conversionMappingRow, `/projects/${projectId}/conversion/mappings/${status}`, {
      method: 'PUT',
      body,
    });
  },
);
