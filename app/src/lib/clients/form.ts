import { email as emailShape } from '../../contracts/common.ts';
import {
  type BusinessType,
  type CreateProjectRequest,
  type ProjectCity,
  website as websiteShape,
} from '../../contracts/projects.ts';
import { ApiError } from '../api/error.ts';

export const NAME_MAX = 120;

export type ClientForm = {
  name: string;
  city: ProjectCity;
  industry: string;
  businessType: BusinessType;
  website: string;
  email: string;
};
export const EMPTY_CLIENT: ClientForm = {
  name: '',
  city: 'Dubai',
  industry: '',
  businessType: 'b2c',
  website: '',
  email: '',
};

/** The two fields every form needs. */
export const hasBasics = (f: Pick<ClientForm, 'name' | 'industry'>): boolean =>
  f.name.trim() !== '' && f.industry.trim() !== '';

export const websiteOk = (v: string): boolean =>
  v.trim() === '' || websiteShape.safeParse(v).success;
export const emailOk = (v: string): boolean => v.trim() === '' || emailShape.safeParse(v).success;

/** Empty optional fields are left out: an absent first user means "invite nobody". */
export function toCreateRequest(f: ClientForm): CreateProjectRequest {
  const [email, website] = [f.email.trim(), f.website.trim()];
  return {
    name: f.name.trim(),
    city: f.city,
    industry: f.industry.trim(),
    businessType: f.businessType,
    ...(email ? { firstUser: { email } } : {}),
    ...(website ? { website } : {}),
  };
}

/** Which field a refused save is about: the api names it when a name or an email is already in use. */
export function conflictField(e: unknown): 'name' | 'email' | null {
  if (!(e instanceof ApiError) || e.code !== 'CONFLICT') return null;
  return e.details?.field === 'email' ? 'email' : 'name';
}
