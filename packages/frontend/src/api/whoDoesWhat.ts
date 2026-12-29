import { useQuery } from '@tanstack/react-query';
import type { JobTitle, Person, PersonAttribute } from '@schaffe/shared';
import { restAll } from './client';
import { qk } from './keys';

export type Colleague = Pick<Person, 'id' | 'display_name' | 'job_title' | 'primary_org_unit_name'>;

/** Everything about people's jobs that can be searched (org units come from useOrgUnits). */
export const useJobs = () =>
  useQuery({
    queryKey: qk.whoDoesWhat,
    queryFn: async ({ signal }) => {
      const [people, titles, descriptions] = await Promise.all([
        restAll<Colleague>('people', { select: 'id,display_name,job_title,primary_org_unit_name', status: 'in.(active,leaving)', order: 'display_name,id' }, signal),
        restAll<JobTitle>('job_titles', { order: 'name' }, signal),
        restAll<Pick<PersonAttribute, 'person_id' | 'value'>>('person_attributes', { select: 'person_id,value', attribute_key: 'eq.job_description', is_current: 'is.true', order: 'id' }, signal),
      ]);
      return { people, titles, descriptions };
    },
  });
