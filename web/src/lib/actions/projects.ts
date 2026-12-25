'use server';

import { revalidatePath } from 'next/cache';
import {
  createProjectRequest,
  createProjectResponse,
  deleteProjectRequest,
  deleteProjectResponse,
  projectDetail,
  updateProjectBusinessTypeRequest,
  updateProjectDetailsRequest,
  updateProjectSettingsRequest,
  updateProjectWebsiteRequest,
} from '../../contracts/projects.ts';
import { defineAction } from '../action.ts';
import { apiCall } from '../api/client.ts';

// F2b. can() runs here for the UX; the api re-checks everything and writes the audit rows.

/**
 * Super admin: a new project and its default pipeline. The first client user's invite is included only when
 * one is given.
 */
export const createProject = defineAction(
  { input: createProjectRequest, action: 'project.create' },
  async ({ input }) => {
    const res = await apiCall(createProjectResponse, '/projects', { method: 'POST', body: input });
    // The shell's client list (switcher) lives in the (app) layout, which client navigation keeps as it is.
    // Marking it stale makes this action's response carry a fresh layout, so the new client appears at once.
    revalidatePath('/[locale]', 'layout');
    return res;
  },
);

/** Staff: a client's time zone and seven per-day business hours. */
export const updateProjectSettings = defineAction(
  {
    input: updateProjectSettingsRequest,
    action: (i) => ({ action: 'project.update', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(projectDetail, `/projects/${input.projectId}/settings`, {
      method: 'PATCH',
      body: input,
    }),
);

/** Staff: set, change or clear a client's website. Its own save, separate from the hours. The api waits for the icon read. */
export const updateProjectWebsite = defineAction(
  {
    input: updateProjectWebsiteRequest,
    action: (i) => ({ action: 'project.update', projectId: i.projectId }),
  },
  async ({ input }) => {
    const res = await apiCall(projectDetail, `/projects/${input.projectId}/website`, {
      method: 'PATCH',
      body: input,
    });
    // The icon sits in the shell's client list (switcher), which lives in the layout.
    revalidatePath('/[locale]', 'layout');
    return res;
  },
);

/** Super admin: delete a client, its data and its client users. The audit history stays. No platform is called. */
export const deleteProject = defineAction(
  {
    input: deleteProjectRequest,
    action: (i) => ({ action: 'project.delete', projectId: i.projectId }),
  },
  async ({ input }) => {
    const res = await apiCall(deleteProjectResponse, `/projects/${input.projectId}`, {
      method: 'DELETE',
      body: input,
    });
    revalidatePath('/[locale]', 'layout');
    return res;
  },
);

/** Staff: a client's name, city and industry. */
export const updateProjectDetails = defineAction(
  {
    input: updateProjectDetailsRequest,
    action: (i) => ({ action: 'project.update', projectId: i.projectId }),
  },
  async ({ input }) => {
    const res = await apiCall(projectDetail, `/projects/${input.projectId}/details`, {
      method: 'PATCH',
      body: input,
    });
    revalidatePath('/[locale]', 'layout'); // the switcher shows the name
    return res;
  },
);

/** Staff: B2B or B2C (R16). Only how Contacts groups people changes. */
export const updateProjectBusinessType = defineAction(
  {
    input: updateProjectBusinessTypeRequest,
    action: (i) => ({ action: 'project.update', projectId: i.projectId }),
  },
  async ({ input }) =>
    apiCall(projectDetail, `/projects/${input.projectId}/business-type`, {
      method: 'PATCH',
      body: input,
    }),
);
